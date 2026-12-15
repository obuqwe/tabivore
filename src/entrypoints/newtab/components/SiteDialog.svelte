<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { t } from '@/lib/t';
  import { logError } from '@/lib/error-log';
  import { hasHistoryAccess, requestHistoryAccess, searchHistory } from '@/lib/history-suggest';
  import { lookupSiteTitle } from '@/lib/site-title';
  import { domainOf, normalizeUrl, suggestFromHistory, type HistorySuggestion, type Site } from '@/lib/shelf';
  import Favicon from '@/lib/ui/Favicon.svelte';

  let {
    site,
    isNew,
    existing,
    onsave,
    ondelete,
    oncancel,
  }: {
    site: Site;
    isNew: boolean;
    /** The permanent sites, so a site that is already there is not suggested again. */
    existing: Site[];
    onsave: (site: Site) => Promise<string | undefined>;
    ondelete: (id: string) => void;
    oncancel: () => void;
  } = $props();

  // The dialog is mounted per edit, so the form starts from the site it was opened for.
  // svelte-ignore state_referenced_locally
  let title = $state(site.title);
  // svelte-ignore state_referenced_locally
  let url = $state(site.url);
  let error = $state('');
  let pressedOnBackdrop = false;
  let dialog: HTMLDialogElement;
  // The dialog is mounted per edit and removed on save, cancel and Escape alike, so focus returns to the opener on destroy.
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  onDestroy(() => {
    if (opener?.isConnected) opener.focus();
  });

  // Address suggestions from the browser history (an optional permission).
  let access = $state<boolean | undefined>();
  let suggestions = $state<HistorySuggestion[]>([]);
  let active = $state(-1);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let searchId = 0;
  let titleId = 0;

  // The name we would use if the field is left empty: what is already known about the typed site.
  let knownTitle = $state<string | undefined>();

  $effect(() => {
    dialog.showModal();
    void hasHistoryAccess()
      .then((granted) => (access = granted))
      .catch(() => (access = false));
    // Once, for the address the dialog opens with; reading it here must not make the effect follow every keystroke.
    untrack(() => {
      if (url) void findKnownTitle();
    });
    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  });

  function clearSuggestions() {
    searchId++;
    suggestions = [];
    active = -1;
  }

  function onAddressInput() {
    titleId++;
    searchId++;
    knownTitle = undefined;
    error = '';
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void search();
      void findKnownTitle();
    }, 120);
  }

  /** A blur cancels suggestions still waiting to appear, but not the title lookup scheduled with them. */
  function onAddressBlur() {
    clearSuggestions();
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    void findKnownTitle();
  }

  async function findKnownTitle() {
    const address = normalizeUrl(url);
    const id = ++titleId;
    const found = address ? await lookupSiteTitle(address).catch(() => undefined) : undefined;
    if (id === titleId) knownTitle = found;
  }

  async function search() {
    const text = url.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
    const id = ++searchId;
    if (!access || text.length < 2) {
      clearSuggestions();
      return;
    }
    // the permission may have been taken back since the dialog opened: then the history is simply not there
    const found = await searchHistory(text).catch(async () => {
      access = await hasHistoryAccess().catch(() => false);
      return [];
    });
    if (id !== searchId) return; // a newer keystroke is already being searched
    suggestions = suggestFromHistory(found, existing);
    active = -1;
  }

  async function enableHistory() {
    access = await requestHistoryAccess().catch(() => false);
    if (access) void search();
  }

  function pick(suggestion: HistorySuggestion) {
    titleId++;
    url = suggestion.url;
    if (!title.trim()) title = suggestion.title;
    clearSuggestions();
    error = '';
    knownTitle = undefined;
  }

  function onAddressKeydown(event: KeyboardEvent) {
    if (suggestions.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      // Cycle through "nothing highlighted" (-1) and every suggestion.
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const slots = suggestions.length + 1;
      active = ((active + 1 + step + slots) % slots) - 1;
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault(); // pick it, do not submit the form
      pick(suggestions[active]!);
    } else if (event.key === 'Escape') {
      event.preventDefault(); // close the list, not the dialog
      clearSuggestions();
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const address = normalizeUrl(url);
    if (!address) {
      error = t('err.enterAddress');
      return;
    }
    // The name: what was typed, else what we know about the site, else its domain.
    let name = title.trim() || knownTitle;
    if (!name) {
      // a failed lookup (the history permission taken back, a tab that closed) must not lose what was typed
      name = await lookupSiteTitle(address).catch((e) => {
        void logError('newtab', e);
        return undefined;
      });
    }
    name ||= domainOf(address);
    error = (await onsave({ ...site, url: address, title: name })) ?? '';
  }
</script>

<!-- A click closes the dialog only when it began on the backdrop too: selecting text and letting go outside must not. -->
<dialog
  bind:this={dialog}
  aria-labelledby="site-dialog-title"
  onclose={oncancel}
  onpointerdown={(e) => (pressedOnBackdrop = e.target === dialog)}
  onclick={(e) => {
    if (e.target === dialog && pressedOnBackdrop) oncancel();
    pressedOnBackdrop = false;
  }}
>
  <form onsubmit={submit}>
    <h3 id="site-dialog-title">{isNew ? t('site.new') : t('site.edit')}</h3>
    <div class="field">
      <label for="site-url">{t('site.address')}</label>
      <div class="combo">
        <input
          id="site-url"
          type="text"
          bind:value={url}
          oninput={onAddressInput}
          onkeydown={onAddressKeydown}
          onblur={onAddressBlur}
          placeholder="github.com"
          autocomplete="off"
          role="combobox"
          aria-expanded={suggestions.length > 0}
          aria-controls="site-suggestions"
          aria-autocomplete="list"
          aria-activedescendant={suggestions.length > 0 && active >= 0 ? `site-suggestion-${active}` : undefined}
        />
        {#if suggestions.length > 0}
          <!-- mousedown keeps the focus in the input, so a click picks before the list closes -->
          <ul id="site-suggestions" class="card list" role="listbox" onmousedown={(e) => e.preventDefault()}>
            {#each suggestions as suggestion, index (suggestion.host)}
              <!--
                The options are not in the tab order: this is a listbox of the combobox pattern, and the input
                drives it with the arrow keys, Enter and Escape (aria-activedescendant). The click is a mouse
                shortcut for the same pick, so the key handler the rule asks for would only duplicate Enter.
              -->
              <!-- svelte-ignore a11y_click_events_have_key_events -->
              <li
                id="site-suggestion-{index}"
                role="option"
                aria-selected={index === active}
                class:active={index === active}
                onclick={() => pick(suggestion)}
                onmouseenter={() => (active = index)}
              >
                <Favicon url={suggestion.url} title={suggestion.title} size={18} />
                <span class="ellipsis">{suggestion.title}</span>
                <span class="muted ellipsis">{suggestion.host}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      {#if access === false}
        <button type="button" class="enable" onclick={enableHistory}>{t('site.enableHistory')}</button>
        <span class="muted">{t('site.historyHint')}</span>
      {/if}
    </div>
    <label>
      {t('site.name')}
      <input type="text" bind:value={title} placeholder={knownTitle ?? 'GitHub'} autocomplete="off" />
    </label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      {#if !isNew}
        <button type="button" class="danger" onclick={() => ondelete(site.id)}>{t('common.delete')}</button>
      {/if}
      <span class="spacer"></span>
      <button type="button" onclick={oncancel}>{t('common.cancel')}</button>
      <button type="submit" class="primary">{t('common.save')}</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: min(380px, calc(100vw - 32px)); padding: 0; overflow: visible;
    color: var(--text); background: var(--card);
    border: 1px solid var(--border); border-radius: 12px;
  }
  dialog::backdrop { background: rgba(0, 0, 0, 0.35); }
  form { display: grid; gap: 12px; padding: 18px; }
  h3 { margin: 0; font-size: 20px; line-height: 1.2; font-weight: 800; }
  label, .field { display: grid; gap: 4px; color: var(--secondary); }
  .combo { position: relative; }
  .list {
    position: absolute; top: calc(100% + 4px); left: 0; right: 0; z-index: 2;
    margin: 0; padding: 4px; list-style: none; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  }
  .list li { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px; cursor: pointer; color: var(--text); }
  .list li .muted { margin-left: auto; flex: none; max-width: 45%; }
  .list li.active { background: var(--hover); }
  .enable { justify-self: start; margin-top: 2px; color: var(--accent); border-color: transparent; padding: 2px 0; }
  .enable:hover { background: none; text-decoration: underline; }
  .error { margin: 0; color: var(--danger); }
  .actions { display: flex; gap: 8px; margin-top: 4px; }
  .spacer { flex: 1; }
  .primary { background: var(--accent-solid); border-color: var(--accent-solid); color: var(--on-solid); }
  .primary:hover { background: var(--accent-solid); filter: brightness(1.1); }
  .danger { color: var(--danger); }
</style>
