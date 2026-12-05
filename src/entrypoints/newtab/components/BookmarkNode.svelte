<script lang="ts">
  import { t } from '@/lib/t';
  import { bookmarkRoot } from '@/lib/bookmark-roots';
  import { countBookmarks } from '@/lib/shelf';
  import Favicon from '@/lib/ui/Favicon.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import { pageOf } from '@/lib/open-link';
  import BookmarkLink from './BookmarkLink.svelte';
  import BookmarkNode from './BookmarkNode.svelte';

  /** A folder draws this many of its entries at first, then this many more each time: a folder of thousands stays light. */
  const PORTION = 200;

  type Node = chrome.bookmarks.BookmarkTreeNode;

  // Looked up when shown, so the names follow a language change.
  const rootTitle = (id: string): string | undefined => {
    const root = bookmarkRoot(id);
    return root && { bar: t('bookmarks.bar'), other: t('bookmarks.other'), mobile: t('bookmarks.mobile') }[root];
  };

  let {
    node,
    open,
    ontoggle,
    root = false,
  }: { node: Node; open: string[]; ontoggle: (id: string) => void; root?: boolean } = $props();

  let shown = $state(PORTION);
  const isOpen = $derived(open.includes(node.id));
  const page = $derived(pageOf(node.children ?? [], shown));
  const title = $derived((root && rootTitle(node.id)) || node.title || t('common.untitled'));
</script>

{#if (node as { type?: string }).type === 'separator'}
  <hr />
{:else if node.url}
  <BookmarkLink url={node.url} class="row bm-leaf">
    <Favicon url={node.url} title={node.title} size={16} />
    <span class="grow ellipsis">{node.title || node.url}</span>
  </BookmarkLink>
{:else}
  <button class="row folder" class:root onclick={() => ontoggle(node.id)} aria-expanded={isOpen}>
    <span class="chevron"><Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={14} /></span>
    <Icon name="folder" />
    <span class="grow ellipsis">{title}</span>
    <span class="muted">{countBookmarks(node)}</span>
  </button>
  {#if isOpen}
    <div class="children">
      {#each page.items as child (child.id)}
        <BookmarkNode node={child} {open} {ontoggle} />
      {/each}
      {#if page.rest > 0}
        <button class="row more" onclick={() => (shown += PORTION)}>{t('bookmarks.more', page.rest)}</button>
      {/if}
    </div>
  {/if}
{/if}

<style>
  .row { padding: 5px 6px; gap: 8px; }
  .folder { width: 100%; border: 0; text-align: left; border-radius: 8px; }
  .folder.root { font-weight: 700; }
  .chevron { color: var(--muted); display: inline-flex; }
  .children { margin-left: 16px; }
  /* the link is drawn by BookmarkLink, so its class is not scoped to this component */
  :global(.row.bm-leaf) { padding: 5px 6px 5px 28px; gap: 8px; }
  .more { width: 100%; border: 0; text-align: left; color: var(--muted); padding-left: 28px; }
</style>
