<script lang="ts">
  import { t } from '@/lib/t';
  import Icon from '@/lib/ui/Icon.svelte';
  import { searchTarget } from '@/lib/shelf';

  let text = $state('');
  /** Why the last attempt did nothing; cleared by the next keystroke. */
  let problem = $state('');

  async function search(query: string) {
    // chrome.search is missing in some browsers (Firefox has browser.search.search instead)
    const api = (globalThis as { browser?: { search?: { search?: (q: { query: string }) => Promise<void> } } }).browser?.search?.search;
    if (typeof chrome !== 'undefined' && typeof chrome.search?.query === 'function') {
      await chrome.search.query({ text: query, disposition: 'CURRENT_TAB' });
    } else if (api) {
      await api({ query });
    } else {
      problem = t('newtab.searchUnavailable');
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const query = text.trim();
    if (!query) return;
    problem = '';
    const target = searchTarget(query);
    try {
      if (target.kind === 'web') location.href = target.url;
      else if (target.kind === 'browser') await chrome.tabs.update({ url: target.url });
      else if (target.kind === 'blocked') problem = t('newtab.searchCantOpen');
      else await search(target.text);
    } catch {
      problem = target.kind === 'search' ? t('newtab.searchUnavailable') : t('newtab.searchCantOpen');
    }
  }
</script>

<div class="box">
<form class="search card" onsubmit={submit} role="search">
  <Icon name="search" />
  <input
    type="text"
    bind:value={text}
    oninput={() => (problem = '')}
    placeholder={t('newtab.search')}
    aria-label={t('newtab.search')}
    aria-describedby={problem ? 'search-problem' : undefined}
    autocomplete="off"
  />
</form>
<p id="search-problem" class="problem" role="status">{problem}</p>
</div>

<style>
  .search {
    display: flex; align-items: center; gap: 10px;
    width: min(560px, 100%); margin: 0 auto; padding: 4px 16px;
    border-radius: 24px; color: var(--muted);
  }
  .search input { border: 0; background: transparent; padding: 8px 0; font-size: 15px; }
  .search input:focus-visible { outline: none; }
  .search:focus-within { border-color: var(--accent); outline: 2px solid var(--accent); outline-offset: 1px; }
  @media (forced-colors: active) {
    .search:focus-within { outline-color: Highlight; }
  }
  .problem { margin: 6px auto 0; width: min(560px, 100%); font-size: 14px; color: var(--muted); text-align: center; }
  .problem:empty { display: none; }
</style>
