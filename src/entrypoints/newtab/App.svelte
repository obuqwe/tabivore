<script lang="ts">
  import { t } from '@/lib/t';
  import Icon from '@/lib/ui/Icon.svelte';
  import LiveRegion from '@/lib/ui/LiveRegion.svelte';
  import BackupNotice from './components/BackupNotice.svelte';
  import Bookmarks from './components/Bookmarks.svelte';
  import Search from './components/Search.svelte';
  import Shelf from './components/Shelf.svelte';
  import Sites from './components/Sites.svelte';
</script>

<button class="settings icon" aria-label={t('newtab.settings')} title={t('newtab.settings')} onclick={() => chrome.runtime.openOptionsPage()}>
  <Icon name="settings" size={18} />
</button>

<LiveRegion />

<main>
  <h1 class="sr-only">{t('newtab.title')}</h1>
  <Search />
  <BackupNotice />
  <Sites />
  <div class="cols">
    <Shelf />
    <Bookmarks />
  </div>
</main>

<style>
  /* In the corner of the page, out of the way of the search box and the columns. */
  .settings { position: fixed; top: 16px; right: 20px; z-index: 5; padding: 8px; }
</style>
