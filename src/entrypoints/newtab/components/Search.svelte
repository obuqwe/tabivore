<script lang="ts">
  import { t } from '@/lib/t';
  import Icon from '@/lib/ui/Icon.svelte';
  import { looksLikeUrl, normalizeUrl } from '@/lib/shelf';

  let text = $state('');

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const query = text.trim();
    if (!query) return;
    const address = looksLikeUrl(query) ? (normalizeUrl(query) ?? undefined) : undefined;
    if (address) location.href = address;
    else void chrome.search.query({ text: query, disposition: 'CURRENT_TAB' });
  }
</script>

<form class="search card" onsubmit={submit} role="search">
  <Icon name="search" />
  <input type="text" bind:value={text} placeholder={t('newtab.search')} aria-label={t('newtab.search')} autocomplete="off" />
</form>

<style>
  .search {
    display: flex; align-items: center; gap: 10px;
    width: min(560px, 100%); margin: 0 auto; padding: 4px 16px;
    border-radius: 24px; color: var(--muted);
  }
  .search input { border: 0; background: transparent; padding: 8px 0; font-size: 14px; }
  .search input:focus-visible { outline: none; }
  .search:focus-within { border-color: var(--accent); outline: 2px solid var(--accent); outline-offset: 1px; }
  @media (forced-colors: active) {
    .search:focus-within { outline-color: Highlight; }
  }
</style>
