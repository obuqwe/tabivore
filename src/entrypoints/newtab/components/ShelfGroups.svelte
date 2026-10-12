<script lang="ts">
  import { t } from '@/lib/t';
  import { stashedGroupsItem } from '@/lib/shelf-storage';
  import { groupMatches, pinnedFirst } from '@/lib/shelf';
  import { stored } from '@/lib/stored.svelte';
  import { cleanDensity } from '@/lib/density';
  import { useSetting } from '@/lib/settings.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import GroupCard from './GroupCard.svelte';
  import OpenGroups from './OpenGroups.svelte';

  const groups = stored(stashedGroupsItem, []);
  const densitySetting = useSetting('shelfDensity');
  const density = $derived(cleanDensity(densitySetting.value));

  let query = $state('');
  let message = $state('');
  let timer: ReturnType<typeof setTimeout>;

  function showError(text: string) {
    message = text || t('err.generic'); // an error without a text must still be seen
    clearTimeout(timer);
    timer = setTimeout(() => (message = ''), 4000);
  }

  $effect(() => {
    return () => clearTimeout(timer);
  });

  // The open groups are listed by OpenGroups; their count is kept here too, to tell an empty block apart.
  let openCount = $state(0);
  $effect(() => {
    // Firefox has no tab groups: nothing to count, and nothing to listen to.
    if (!chrome.tabGroups) return;
    let alive = true;
    let windowId: number | undefined;
    const count = async () => {
      try {
        windowId ??= (await chrome.windows.getCurrent()).id;
        if (windowId === undefined) return;
        const found = await chrome.tabGroups.query({ windowId });
        if (alive) openCount = found.length;
      } catch {
        // the window or the API is gone (or refused): the count keeps what it had
      }
    };
    void count();
    const listeners: Array<[chrome.events.Event<(...args: any[]) => void>, (...args: any[]) => void]> = [
      [chrome.tabGroups.onCreated, () => void count()],
      [chrome.tabGroups.onRemoved, () => void count()],
    ];
    for (const [event, listener] of listeners) event.addListener(listener);
    return () => {
      alive = false;
      for (const [event, listener] of listeners) event.removeListener(listener);
    };
  });

  const searching = $derived(query.trim() !== '');
  const hasGroups = $derived(groups.value.length > 0);
  const shownGroups = $derived(pinnedFirst(groups.value.filter((group) => groupMatches(group, query))));
  const noMatches = $derived(searching && hasGroups && shownGroups.length === 0);
  const isEmpty = $derived(groups.ready && !hasGroups && openCount === 0);
</script>

<section aria-labelledby="shelf-groups-title" data-density={density}>
  <!-- tabindex -1: the keyboard focus lands here when the last group is removed and there is no search field -->
  <h2 id="shelf-groups-title" tabindex="-1"><Icon name="archive" size={15} />{t('shelf.groupsTitle')}</h2>

  {#if hasGroups}
    <div class="card shelf-find">
      <Icon name="search" size={14} />
      <input
        type="text"
        data-shelf-search
        bind:value={query}
        placeholder={t('shelf.searchGroups')}
        aria-label={t('shelf.searchGroups')}
        autocomplete="off"
        onkeydown={(e) => {
          if (e.key === 'Escape') query = '';
        }}
      />
    </div>
  {/if}

  <OpenGroups onerror={showError} />

  {#if message}<p class="error" role="alert">{message}</p>{/if}

  <ul class="groups">
    {#each shownGroups as group (group.id)}
      <li>
        <GroupCard {group} query={query} onerror={showError} />
      </li>
    {/each}
  </ul>

  {#if noMatches}
    <p class="empty">{t('shelf.noMatches')}</p>
  {/if}

  {#if isEmpty}
    <p class="empty">{t('shelf.noGroups')}</p>
  {/if}
</section>

<style>
  /* minmax(0, 1fr): a long title in an open group must not widen the column into its neighbour. */
  .groups { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin: 0 0 12px; padding: 0; list-style: none; }
  .groups:empty { margin: 0; }
  .error { margin: 0 0 8px; color: var(--danger); }
  .shelf-find { display: flex; align-items: center; gap: 8px; padding: 2px 10px; margin-bottom: 8px; color: var(--muted); }
  .shelf-find input { border: 0; background: transparent; padding: 6px 0; }
  /* The field has no outline of its own; the box around it shows where the keyboard focus is. */
  .shelf-find input:focus-visible { outline: none; }
  .shelf-find:focus-within { border-color: var(--accent); outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
