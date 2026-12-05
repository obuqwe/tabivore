<script lang="ts">
  import { saveOrNotify } from '@/lib/undo.svelte';
  import { t } from '@/lib/t';
  import { domainOf } from '@/lib/shelf';
  import { bookmarkBarId } from '@/lib/bookmark-roots';
  import { bookmarkOpenItem, updateItem } from '@/lib/shelf-storage';
  import { stored } from '@/lib/stored.svelte';
  import Favicon from '@/lib/ui/Favicon.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import BookmarkLink from './BookmarkLink.svelte';
  import BookmarkNode from './BookmarkNode.svelte';

  /** How many search results are drawn; when there are more, the list says so. */
  const MAX_RESULTS = 50;

  type Node = chrome.bookmarks.BookmarkTreeNode;

  const openFolders = stored(bookmarkOpenItem, [bookmarkBarId()]);

  let roots = $state<Node[]>([]);
  let query = $state('');
  let results = $state<Node[]>([]);
  let found = $state(0);
  /** Grows with every reload of the tree, so a search is repeated when the bookmarks changed under it. */
  let revision = $state(0);

  async function load() {
    try {
      const [tree] = await chrome.bookmarks.getTree();
      roots = (tree?.children ?? []).filter((root) => (root.children?.length ?? 0) > 0 || root.id === bookmarkBarId());
      revision++;
    } catch {
      /* the tree stays as it was */
    }
  }

  $effect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 250); // one reload for a burst of events (an import, a sync)
    };
    soon();
    const events = [
      chrome.bookmarks.onCreated,
      chrome.bookmarks.onRemoved,
      chrome.bookmarks.onChanged,
      chrome.bookmarks.onMoved,
      // Firefox has no such event: left out of its build, and skipped if a browser lacks it anyway.
      ...(import.meta.env.FIREFOX ? [] : [chrome.bookmarks.onChildrenReordered]),
    ].filter(Boolean) as chrome.events.Event<() => void>[];
    for (const event of events) event.addListener(soon);
    return () => {
      clearTimeout(timer);
      for (const event of events) event.removeListener(soon);
    };
  });

  $effect(() => {
    const text = query.trim();
    void revision;
    if (!text) {
      results = [];
      found = 0;
      return;
    }
    let current = true;
    void chrome.bookmarks
      .search(text)
      .then((nodes) => {
        if (!current) return;
        const links = nodes.filter((node) => node.url);
        found = links.length;
        results = links.slice(0, MAX_RESULTS);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  });

  function toggle(id: string) {
    void saveOrNotify(() => updateItem(bookmarkOpenItem, (ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])));
  }
</script>

<section aria-labelledby="bookmarks-title">
  <h2 id="bookmarks-title"><Icon name="bookmarks" size={15} />{t('bookmarks.title')}</h2>

  <div class="card find">
    <Icon name="search" size={14} />
    <input type="text" bind:value={query} placeholder={t('bookmarks.search')} aria-label={t('bookmarks.search')} autocomplete="off" />
  </div>

  <div class="card tree">
    {#if query.trim()}
      {#each results as node (node.id)}
        <BookmarkLink url={node.url!} class="row">
          <Favicon url={node.url!} title={node.title} size={16} />
          <span class="grow">
            <span class="ellipsis block">{node.title || node.url}</span>
            <span class="muted ellipsis block">{domainOf(node.url!)}</span>
          </span>
        </BookmarkLink>
      {:else}
        <p class="empty">{t('bookmarks.none')}</p>
      {/each}
      {#if found > results.length}
        <p class="muted capped" role="status">{t('bookmarks.firstShown', results.length, found)}</p>
      {/if}
    {:else}
      {#each roots as root (root.id)}
        <BookmarkNode node={root} open={openFolders.value} ontoggle={toggle} root />
      {/each}
    {/if}
  </div>
</section>

<style>
  .find { display: flex; align-items: center; gap: 8px; padding: 2px 10px; margin-bottom: 8px; color: var(--muted); }
  .find input { border: 0; background: transparent; padding: 6px 0; }
  .find input:focus-visible { outline: none; }
  .find:focus-within { border-color: var(--accent); outline: 2px solid var(--accent); outline-offset: 1px; }
  @media (forced-colors: active) {
    .find:focus-within { outline-color: Highlight; }
  }
  .tree { padding: 6px; }
  .block { display: block; }
  .capped { margin: 6px 8px 2px; }
</style>
