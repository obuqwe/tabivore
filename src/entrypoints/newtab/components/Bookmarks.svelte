<script lang="ts">
  import { t } from '@/lib/t';
  import { domainOf } from '@/lib/shelf';
  import { bookmarkOpenItem, updateItem } from '@/lib/shelf-storage';
  import { stored } from '@/lib/stored.svelte';
  import Favicon from '@/lib/ui/Favicon.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import BookmarkNode from './BookmarkNode.svelte';

  type Node = chrome.bookmarks.BookmarkTreeNode;

  const openFolders = stored(bookmarkOpenItem, ['1']);

  let roots = $state<Node[]>([]);
  let query = $state('');
  let results = $state<Node[]>([]);

  async function load() {
    const [tree] = await chrome.bookmarks.getTree();
    roots = (tree?.children ?? []).filter((root) => (root.children?.length ?? 0) > 0 || root.id === '1');
  }

  $effect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 100);
    };
    soon();
    const events = [
      chrome.bookmarks.onCreated,
      chrome.bookmarks.onRemoved,
      chrome.bookmarks.onChanged,
      chrome.bookmarks.onMoved,
      chrome.bookmarks.onChildrenReordered,
    ] as chrome.events.Event<() => void>[];
    for (const event of events) event.addListener(soon);
    return () => {
      clearTimeout(timer);
      for (const event of events) event.removeListener(soon);
    };
  });

  $effect(() => {
    const text = query.trim();
    if (!text) {
      results = [];
      return;
    }
    let current = true;
    void chrome.bookmarks.search(text).then((found) => {
      if (current) results = found.filter((node) => node.url).slice(0, 50);
    });
    return () => {
      current = false;
    };
  });

  function toggle(id: string) {
    void updateItem(bookmarkOpenItem, (ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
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
        <a class="row" href={node.url} title={node.url}>
          <Favicon url={node.url!} title={node.title} size={16} />
          <span class="grow">
            <span class="ellipsis block">{node.title || node.url}</span>
            <span class="muted ellipsis block">{domainOf(node.url!)}</span>
          </span>
        </a>
      {:else}
        <p class="empty">{t('bookmarks.none')}</p>
      {/each}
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
</style>
