<script lang="ts">
  import { t } from '@/lib/t';
  import { stashedGroupsItem, stashedTabsItem } from '@/lib/shelf-storage';
  import { groupMatches, pinnedFirst, tabMatches } from '@/lib/shelf';
  import { stored } from '@/lib/stored.svelte';
  import { cleanDensity } from '@/lib/density';
  import { useSetting } from '@/lib/settings.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
    import GroupCard from './GroupCard.svelte';
  import OpenGroups from './OpenGroups.svelte';
  import StashedTabs from './StashedTabs.svelte';
  import UndoHost from './UndoHost.svelte';

  const groups = stored(stashedGroupsItem, []);
  const tabs = stored(stashedTabsItem, []);
  const densitySetting = useSetting('shelfDensity');
  const density = $derived(cleanDensity(densitySetting.value));

  let query = $state('');
  let message = $state('');
  let shortcut = $state('');
  let timer: ReturnType<typeof setTimeout>;

  function showError(text: string) {
    message = text;
    clearTimeout(timer);
    timer = setTimeout(() => (message = ''), 4000);
  }

  $effect(() => {
    void chrome.commands.getAll().then((all) => {
      shortcut = all.find((c) => c.name === 'stash-tab')?.shortcut ?? '';
    });
    return () => clearTimeout(timer);
  });

  const isEmpty = $derived(groups.ready && tabs.ready && groups.value.length === 0 && tabs.value.length === 0);
  const hasItems = $derived(groups.value.length > 0 || tabs.value.length > 0);
  const searching = $derived(query.trim() !== '');
  const shownGroups = $derived(pinnedFirst(groups.value.filter((group) => groupMatches(group, query))));
  const shownTabs = $derived(tabs.value.filter((tab) => tabMatches(tab, query)));
  const noMatches = $derived(searching && hasItems && shownGroups.length === 0 && shownTabs.length === 0);
</script>

<section aria-labelledby="shelf-title" data-density={density}>
  <!-- tabindex -1: the keyboard focus lands here when the last entry is removed and there is no search field -->
  <h2 id="shelf-title" tabindex="-1"><Icon name="archive" size={15} />{t('shelf.title')}</h2>

  {#if hasItems}
    <div class="card shelf-find">
      <Icon name="search" size={14} />
      <input
        type="text"
        data-shelf-search
        bind:value={query}
        placeholder={t('shelf.search')}
        aria-label={t('shelf.search')}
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
        <GroupCard {group} {query} onerror={showError} />
      </li>
    {/each}
  </ul>

  <StashedTabs query={query} />

  {#if noMatches}
    <p class="empty">{t('shelf.noMatches')}</p>
  {/if}

  {#if isEmpty}
    <p class="empty">{shortcut ? t('shelf.emptyWithShortcut', shortcut) : t('shelf.empty')}</p>
    <ul class="hints">
      <li>{t('shelf.hintQuote')}</li>
      <li>{t('shelf.hintSwipe')}</li>
      <li>{t('shelf.hintOnce')}</li>
    </ul>
  {/if}

  <UndoHost />
</section>

<style>
  /* minmax(0, 1fr): a long title in an open group must not widen the column into its neighbour. */
  .groups { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin: 0 0 12px; padding: 0; list-style: none; }
  .groups:empty { margin: 0; }
  .hints { margin: 0; padding: 0 8px 0 28px; color: var(--muted); font-size: 13px; display: grid; gap: 4px; }
  .error { margin: 0 0 8px; color: var(--danger); }
  .shelf-find { display: flex; align-items: center; gap: 8px; padding: 2px 10px; margin-bottom: 8px; color: var(--muted); }
  .shelf-find input { border: 0; background: transparent; padding: 6px 0; }
  /* The field has no outline of its own; the box around it shows where the keyboard focus is. */
  .shelf-find input:focus-visible { outline: none; }
  .shelf-find:focus-within { border-color: var(--accent); outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
