<script lang="ts">
  import { t } from '@/lib/t';
  import { useSetting } from '@/lib/settings.svelte';
  import { blocksAt, cleanLayout, visibleCount, type BlockId } from '@/lib/layout';
  import Icon from '@/lib/ui/Icon.svelte';
  import LiveRegion from '@/lib/ui/LiveRegion.svelte';
  import BackupNotice from './components/BackupNotice.svelte';
  import Bookmarks from './components/Bookmarks.svelte';
  import Search from './components/Search.svelte';
  import ShortcutNotice from './components/ShortcutNotice.svelte';
  import SiteAccessNotice from '@/lib/ui/SiteAccessNotice.svelte';
  import ShelfGroups from './components/ShelfGroups.svelte';
  import ShelfTabs from './components/ShelfTabs.svelte';
  import Sites from './components/Sites.svelte';
  import UndoHost from './components/UndoHost.svelte';
  import { rememberSavedSiteIcons, rememberTopSiteIcons } from '@/lib/site-icons';

  // Firefox has no _favicon page: collect the icons the browser can give now (see site-icons.ts).
  if (import.meta.env.FIREFOX) void rememberTopSiteIcons().then(rememberSavedSiteIcons);

  // The user's layout: which blocks are shown, where, and in how many columns.
  const layoutSetting = useSetting('layout');
  const layout = $derived(cleanLayout(layoutSetting.value));
  const topBlocks = $derived(blocksAt(layout, 'top'));
  // Only the columns that have at least one visible block are rendered.
  const columns = $derived(
    ([1, 2, 3] as const)
      .slice(0, layout.columns)
      .map((place) => ({ place, blocks: blocksAt(layout, place) }))
      .filter((column) => column.blocks.length > 0)
  );
</script>

{#snippet blockView(id: BlockId)}
  {#if id === 'sites'}
    <Sites />
  {:else if id === 'groups'}
    <ShelfGroups />
  {:else if id === 'tabs'}
    <ShelfTabs />
  {:else if id === 'bookmarks'}
    <Bookmarks />
  {/if}
{/snippet}

<button class="settings icon" aria-label={t('newtab.settings')} title={t('newtab.settings')} onclick={() => chrome.runtime.openOptionsPage()}>
  <Icon name="settings" size={18} />
</button>

<LiveRegion />

<main>
  <h1 class="sr-only">{t('newtab.title')}</h1>
  <Search />
  <BackupNotice />
  <ShortcutNotice />
  <SiteAccessNotice />
  {#each topBlocks as block (block.id)}
    {@render blockView(block.id)}
  {/each}
  {#if columns.length > 0}
    <div class="cols" data-count={columns.length}>
      {#each columns as column (column.place)}
        <div class="col">
          {#each column.blocks as block (block.id)}
            {@render blockView(block.id)}
          {/each}
        </div>
      {/each}
    </div>
  {/if}
  {#if visibleCount(layout) === 0}
    <p class="empty">{t('layout.allHidden')}</p>
  {/if}
  <UndoHost />
</main>

<style>
  /* In the corner of the page, out of the way of the search box and the columns. */
  .settings { position: fixed; top: 16px; right: 20px; z-index: 5; padding: 8px; }
</style>
