<script lang="ts">
  import { t } from '@/lib/t';
  import { stashedGroupsItem, stashedTabsItem } from '@/lib/shelf-storage';
  import { tabMatches } from '@/lib/shelf';
  import { stored } from '@/lib/stored.svelte';
  import { cleanDensity } from '@/lib/density';
  import { useSetting } from '@/lib/settings.svelte';
  import { isLinkDrag, LINK_DRAG_TYPE, onDragFinished, parseLinkDrag } from '@/lib/drag';
  import { moveOutOfGroup } from '@/lib/shelf-actions';
  import { canOpenShortcuts, openShortcutsPage } from '@/lib/shortcuts-page';
  import Icon from '@/lib/ui/Icon.svelte';
  import StashedTabs from './StashedTabs.svelte';

  const groups = stored(stashedGroupsItem, []);
  const tabs = stored(stashedTabsItem, []);
  const densitySetting = useSetting('shelfDensity');
  const density = $derived(cleanDensity(densitySetting.value));

  let query = $state('');
  let message = $state('');
  let shortcut = $state('');
  /** The browser answered, so an empty `shortcut` really means "not assigned" and not "could not ask". */
  let shortcutKnown = $state(false);
  let timer: ReturnType<typeof setTimeout>;

  function showError(text: string) {
    message = text || t('err.generic'); // an error without a text must still be seen
    clearTimeout(timer);
    timer = setTimeout(() => (message = ''), 4000);
  }

  $effect(() => {
    let alive = true;
    // The shortcut is only a hint: a browser without the API, or a refusal, leaves the plain text.
    try {
      void Promise.resolve(chrome.commands?.getAll())
        .then((all) => {
          if (!alive || !Array.isArray(all)) return;
          shortcut = all.find((c) => c.name === 'stash-tab')?.shortcut ?? '';
          shortcutKnown = true;
        })
        .catch(() => {});
    } catch {
      // no commands API
    }
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  });

  /** A link is being dragged out of a group: the list of separate tabs shows where to drop it. */
  let linkDrag = $state(false);
  let overLoose = $state(false);

  $effect(() => {
    const start = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes(LINK_DRAG_TYPE)) linkDrag = true;
    };
    // Also the pointer being released and Escape: a drag that ended unseen must not leave the frame on.
    const stop = onDragFinished(() => (linkDrag = overLoose = false));
    window.addEventListener('dragstart', start);
    return () => {
      stop();
      window.removeEventListener('dragstart', start);
    };
  });

  async function dropLink(event: DragEvent) {
    if (!isLinkDrag(event)) return;
    event.preventDefault();
    overLoose = false;
    const link = parseLinkDrag(event.dataTransfer?.getData(LINK_DRAG_TYPE));
    if (!link) return;
    const result = await moveOutOfGroup(link.groupId, link.index, link.url);
    if (result === 'missing') showError(t('dnd.gone'));
    // The new tab is at the top of the list, but a search may not show it: say where it went.
    else if (result === 'moved' && searching) {
      showError(t('dnd.movedOutSearching')); // an alert: announced and shown
    }
  }

  const searching = $derived(query.trim() !== '');
  const hasTabs = $derived(tabs.value.length > 0);
  const shownTabs = $derived(tabs.value.filter((tab) => tabMatches(tab, query)));
  const noMatches = $derived(searching && hasTabs && shownTabs.length === 0);
  const noTabs = $derived(tabs.ready && !hasTabs && groups.value.length > 0);
  const isEmpty = $derived(groups.ready && tabs.ready && groups.value.length === 0 && tabs.value.length === 0);
</script>

<section aria-labelledby="shelf-tabs-title" data-density={density}>
  <!-- tabindex -1: the keyboard focus lands here when the last tab is removed and there is no search field -->
  <h2 id="shelf-tabs-title" tabindex="-1"><Icon name="link" size={15} />{t('stashed.title')}</h2>

  {#if hasTabs}
    <div class="card shelf-find">
      <Icon name="search" size={14} />
      <input
        type="text"
        data-shelf-search
        bind:value={query}
        placeholder={t('shelf.searchTabs')}
        aria-label={t('shelf.searchTabs')}
        autocomplete="off"
        onkeydown={(e) => {
          if (e.key === 'Escape') query = '';
        }}
      />
    </div>
  {/if}

  {#if message}<p class="error" role="alert">{message}</p>{/if}

  <!-- Where a link dragged out of a group lands; the "take out" button on each link does the same from the keyboard. -->
  <div
    class="loose"
    class:armed={linkDrag}
    class:over={overLoose}
    role="presentation"
    ondragover={(e) => {
      if (!isLinkDrag(e)) return;
      e.preventDefault();
      overLoose = true;
    }}
    ondragleave={(e) => {
      if (!(e.currentTarget as Element).contains(e.relatedTarget as Node | null)) overLoose = false;
    }}
    ondrop={dropLink}
  >
    {#if linkDrag}<p class="drophint">{t('dnd.dropOut')}</p>{/if}
    <StashedTabs query={query} />
  </div>

  {#if noMatches}
    <p class="empty">{t('shelf.noMatches')}</p>
  {/if}

  {#if noTabs}
    <p class="empty">{t('shelf.noTabs')}</p>
  {/if}

  {#if isEmpty}
    <p class="empty">{shortcut ? t('shelf.emptyWithShortcut', shortcut) : t('shelf.empty')}</p>
    <!-- Chrome leaves a suggested key unset when another extension (a second copy of this one) has it: say so. -->
    {#if shortcutKnown && !shortcut && canOpenShortcuts()}
      <p class="set-shortcut"><button onclick={() => void openShortcutsPage()}>{t('shelf.setShortcut')}</button></p>
    {/if}
    <ul class="hints">
      <li>{t('shelf.hintQuote')}</li>
      <li>{t('shelf.hintSwipe')}</li>
      <li>{t('shelf.hintOnce')}</li>
    </ul>
  {/if}
</section>

<style>
  .loose { border-radius: 10px; }
  .set-shortcut { margin: 0 0 12px; padding: 0 8px; }
  .loose.armed { outline: 2px dashed var(--border-strong); outline-offset: 4px; min-height: 64px; }
  .loose.over { outline-color: var(--accent); background: var(--hover); }
  .drophint { margin: 0 0 8px; color: var(--secondary); text-align: center; pointer-events: none; }
  .hints { margin: 0; padding: 0 8px 0 28px; color: var(--muted); font-size: 13px; display: grid; gap: 4px; }
  .error { margin: 0 0 8px; color: var(--danger); }
  .shelf-find { display: flex; align-items: center; gap: 8px; padding: 2px 10px; margin-bottom: 8px; color: var(--muted); }
  .shelf-find input { border: 0; background: transparent; padding: 6px 0; }
  /* The field has no outline of its own; the box around it shows where the keyboard focus is. */
  .shelf-find input:focus-visible { outline: none; }
  .shelf-find:focus-within { border-color: var(--accent); outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
