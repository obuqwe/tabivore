<script lang="ts">
  import { saveOrNotify } from '@/lib/undo.svelte';
  import { t } from '@/lib/t';
  import { newId, shortTitle, suggestSites, type Site, type Suggestion, type TopSite } from '@/lib/shelf';
  import { addSuggested, dismissHost, tileFromTopSite } from '@/lib/site-list';
  import { suggestionsEnabledItem } from '@/lib/suggestions-pref';
  import { dismissedSuggestionsItem, sitesItem, updateItem } from '@/lib/shelf-storage';
  import { stored } from '@/lib/stored.svelte';
  import Favicon from '@/lib/ui/Favicon.svelte';
  import Icon from '@/lib/ui/Icon.svelte';

  let { sites }: { sites: Site[] } = $props();

  let top = $state<TopSite[]>([]);
  const dismissed = stored(dismissedSuggestionsItem, []);
  // On unless the user turned it off in the settings; the list is not even asked for while it is off.
  const enabled = stored(suggestionsEnabledItem, true);

  $effect(() => {
    if (!enabled.ready || !enabled.value) {
      top = [];
      return;
    }
    let current = true;
    void chrome.topSites
      .get()
      .then((found) => current && (top = found))
      .catch(() => {});
    return () => {
      current = false;
    };
  });

  // Derived from the permanent sites, so a site leaves the suggestions as soon as it is added.
  const suggestions = $derived(enabled.ready && enabled.value ? suggestSites(top, sites, dismissed.value) : []);

  function add(site: Suggestion) {
    // the origin of the visited page, not the page itself; checked against the stored list, so a double click adds one tile
    const tile = tileFromTopSite(site, shortTitle(site.title, site.url), newId());
    if (tile) void saveOrNotify(() => updateItem(sitesItem, (list) => addSuggested(list, tile)));
  }

  const dismiss = (site: Suggestion) => void saveOrNotify(() => updateItem(dismissedSuggestionsItem, (hosts) => dismissHost(hosts, site.host)));
</script>

{#if suggestions.length > 0}
  <div class="suggest">
    <span class="muted label">{t('suggest.label')}</span>
    {#each suggestions as site (site.host)}
      <span class="chip">
        <button class="pick" title={t('suggest.add', site.host)} onclick={() => add(site)}>
          <Favicon url={site.url} title={site.title} size={16} />
          <span class="ellipsis">{shortTitle(site.title, site.url)}</span>
          <Icon name="plus" size={13} />
        </button>
        <button class="icon dismiss" aria-label={t('suggest.dismiss', site.host)} onclick={() => dismiss(site)}>
          <Icon name="x" size={12} />
        </button>
      </span>
    {/each}
  </div>
{/if}

<style>
  .suggest { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; }
  .label { margin-right: 4px; }
  .chip {
    display: inline-flex; align-items: center; max-width: 220px;
    border: 1px solid var(--border-strong); border-radius: 16px; background: var(--card);
  }
  .pick { display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: 16px; padding: 4px 6px 4px 8px; min-width: 0; }
  .pick :global(svg) { color: var(--muted); flex: none; }
  .pick:hover :global(svg) { color: var(--accent); }
  .dismiss { margin-right: 4px; padding: 2px; opacity: 0; }
  .chip:hover .dismiss, .chip:focus-within .dismiss, .dismiss:focus-visible { opacity: 1; }
  /* Touch screens have no hover, so the dismiss button would otherwise stay invisible. */
  @media (hover: none) {
    .dismiss { opacity: 1; }
  }
</style>
