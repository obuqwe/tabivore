<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '@/lib/t';
  import { command } from '@/lib/api';
  import { logError } from '@/lib/error-log';
  import { colorOf, describeSaveError, domainOf, editGroupTab, formatFullDate, formatSavedAt, highlightParts, saveGroup, setPinned, tabsCount, visibleGroupTabs, type StashedGroup, type StashedGroupTab } from '@/lib/shelf';
  import { stashedGroupsItem, updateItem } from '@/lib/shelf-storage';
  import { addTabToGroup, deleteGroup, moveLinkToGroup, moveOutOfGroup } from '@/lib/shelf-actions';
  import { announce } from '@/lib/announce.svelte';
  import { isLinkDrag, isTabDrag, LINK_DRAG_TYPE, linkDragData, parseLinkDrag, TAB_DRAG_TYPE } from '@/lib/drag';
  import { openUrls } from '@/lib/open-tabs';
  import { cleanDensity } from '@/lib/density';
  import { useSetting } from '@/lib/settings.svelte';
  import Favicon from '@/lib/ui/Favicon.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import LinkDialog from './LinkDialog.svelte';

  let { group, query = '', onerror }: { group: StashedGroup; query?: string; onerror: (message: string) => void } = $props();

  const MAX_ICONS = 8;

  // Ids for the card's title and its list, so the title button can name the list it controls.
  const titleId = $derived(`group-title-${group.id}`);
  const panelId = $derived(`group-panel-${group.id}`);

  let expanded = $state(false);
  let renaming = $state(false);
  let name = $state('');
  let linkEditing = $state<number | null>(null);
  const densitySetting = useSetting('shelfDensity');
  const compact = $derived(cleanDensity(densitySetting.value) === 'compact');

  // While searching, a card is always shown open, with only the links found; `expanded` keeps its stored state.
  const searching = $derived(query.trim() !== '');
  const showList = $derived(expanded || searching);
  // Rows keep their index in the full group: the link editor saves by that index.
  const rows = $derived.by(() => {
    const found = new Set(visibleGroupTabs(group, query));
    return group.tabs.map((tab, index) => ({ tab, index })).filter((row) => found.has(row.tab));
  });

  async function saveLink(index: number, link: StashedGroupTab): Promise<string | undefined> {
    try {
      // The group is read from storage, so a change made meanwhile (a rename, a re-stash) is not undone.
      await updateItem(stashedGroupsItem, (list) =>
        list.map((g) => (g.id === group.id ? editGroupTab(g, index, link) : g)),
      );
    } catch (e) {
      void logError('newtab', e);
      return describeSaveError(e);
    }
    linkEditing = null;
  }

  /** The name of the group for the labels of its buttons. */
  const groupName = $derived(group.title || t('common.untitled'));

  const hidden = $derived(Math.max(0, group.tabs.length - MAX_ICONS));

  async function open() {
    const result = await command({ type: 'restore-group', id: group.id });
    if (!result.ok) onerror(result.error ?? '');
  }

  /**
   * A click anywhere on the card, not only on the title, opens or closes it. Buttons, links and the
   * name field keep their own behaviour, and so does selecting text; the title button remains the
   * keyboard way in.
   */
  function toggleFromCard(event: MouseEvent) {
    if ((event.target as Element).closest('a, button, input')) return;
    if (window.getSelection()?.toString()) return;
    expanded = !expanded;
  }

  function startRename() {
    name = group.title;
    renaming = true;
  }

  function finishRename() {
    if (!renaming) return;
    renaming = false;
    const title = name.trim();
    // A snapshot: storage cannot serialise Svelte's reactive proxies.
    if (title && title !== group.title) void updateItem(stashedGroupsItem, (list) => saveGroup(list, { ...$state.snapshot(group), title }));
  }

  const remove = () => void deleteGroup(group.id);

  const pin = () => void updateItem(stashedGroupsItem, (list) => setPinned(list, group.id, !group.pinned));

  /** Open the links the search found, in background tabs (the whole group opens with the Open button). */
  async function openFound() {
    const n = await openUrls(rows.map((row) => row.tab.url));
    announce(t('bulk.opened', tabsCount(n)));
  }

  /** A tab dragged from the shelf's list onto the card joins the group. */
  let over = $state(false);
  async function dropTab(event: DragEvent) {
    event.preventDefault();
    over = false;
    const link = parseLinkDrag(event.dataTransfer?.getData(LINK_DRAG_TYPE));
    if (link) {
      // A link dragged out of another open group; dropped on its own group it stays where it is.
      const name = group.title || t('common.untitled');
      const result = await moveLinkToGroup(link.groupId, link.index, group.id);
      if (result === 'moved') announce(t('dnd.added', name));
      else if (result === 'duplicate') onerror(t('dnd.duplicate', name));
      else if (result === 'missing') onerror(t('dnd.gone'));
      return;
    }
    const id = event.dataTransfer?.getData(TAB_DRAG_TYPE);
    if (!id) return;
    const name = group.title || t('common.untitled');
    const result = await addTabToGroup(id, group.id);
    if (result === 'added') announce(t('dnd.added', name));
    else if (result === 'duplicate') onerror(t('dnd.duplicate', name));
  }

  /** Take a link out of the group; the focus stays on the next "take out" button, else moves to the shelf search. */
  async function moveOut(index: number, position: number, from: HTMLElement) {
    const card = from.closest('[data-shelf-kind="group"]');
    const result = await moveOutOfGroup(group.id, index);
    if (result !== 'moved') return;
    await tick();
    const left = card?.isConnected ? [...card.querySelectorAll<HTMLElement>('[data-act="moveOut"]')] : [];
    (left[Math.min(position, left.length - 1)] ?? document.querySelector<HTMLElement>('[data-shelf-search]'))?.focus();
  }

  const focusOnMount = (node: HTMLInputElement) => {
    node.focus();
    node.select();
  };
</script>

<!-- text with the search terms wrapped in <mark> -->
{#snippet marked(text: string)}
  {#each highlightParts(text, query) as part}{#if part.match}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}
{/snippet}

<!--
  The click on the card is a mouse convenience only: the title button is the keyboard and screen reader control
  for the same toggle, so the wrapper is presentational and the card itself is a named group.
-->
<div
  class="card group"
  class:over
  data-shelf-kind="group"
  data-shelf-id={group.id}
  role="presentation"
  onclick={toggleFromCard}
  ondragover={(e) => {
    if (!isTabDrag(e) && !isLinkDrag(e)) return;
    e.preventDefault();
    over = true;
  }}
  ondragleave={(e) => {
    if (!(e.currentTarget as Element).contains(e.relatedTarget as Node | null)) over = false;
  }}
  ondrop={dropTab}
>
  <div class="stripe" style="background:{colorOf(group.color)}"></div>
  <div class="body" role="group" aria-labelledby={renaming ? undefined : titleId} aria-label={renaming ? t('group.name') : undefined}>
    <div class="head">
      {#if renaming}
        <input
          class="rename"
          bind:value={name}
          use:focusOnMount
          aria-label={t('group.name')}
          onblur={finishRename}
          onkeydown={(e) => {
            if (e.key === 'Enter') finishRename();
            if (e.key === 'Escape') renaming = false;
          }}
        />
      {:else}
        <h3 class="heading">
          <button id={titleId} class="title" data-act="toggle" onclick={() => (expanded = !expanded)} aria-expanded={showList} aria-controls={panelId}>
            <Icon name={showList ? 'chevron-down' : 'chevron-right'} size={14} />
            <span class="ellipsis">{@render marked(group.title || t('common.untitled'))}</span>
          </button>
        </h3>
      {/if}
      <span class="muted" title={formatFullDate(group.savedAt)}>
        {tabsCount(group.tabs.length)} · {formatSavedAt(group.savedAt)}
      </span>
      <button class="icon pin" class:on={group.pinned} data-act="pin" aria-label={t('entry.pin', groupName)} aria-pressed={!!group.pinned} title={group.pinned ? t('pin.unpin') : t('pin.pin')} onclick={pin}>
        <Icon name="pin" size={13} />
      </button>
      <button class="icon" data-act="rename" aria-label={t('entry.groupRename', groupName)} title={t('group.rename')} onclick={startRename}><Icon name="pencil" size={13} /></button>
      <button class="icon" data-act="groupDelete" aria-label={t('entry.groupDelete', groupName)} title={t('group.delete')} onclick={remove}><Icon name="x" size={14} /></button>
      {#if searching && rows.length > 0}
        <button onclick={openFound}>{t('group.openFound', rows.length)}</button>
      {/if}
      <button data-act="open" aria-label={t('entry.groupOpen', groupName)} onclick={open}>{t('common.open')}</button>
    </div>

    {#if showList}
      <div class="list" id={panelId}>
        <!-- the same address can be in a group twice, so rows are not keyed by it -->
        {#each rows as { tab, index }, position}
          <div
            class="row grab"
            class:compact
            role="group"
            draggable="true"
            ondragstart={(e) => {
              e.dataTransfer!.effectAllowed = 'move';
              e.dataTransfer!.setData('text/plain', tab.url);
              e.dataTransfer!.setData(LINK_DRAG_TYPE, linkDragData(group.id, index));
            }}
          >
            <a class="grow link" href={tab.url} draggable="false">
              <Favicon url={tab.url} title={tab.title} size={20} />
              <span class="grow">
                <span class="ellipsis block">{@render marked(tab.title)}</span>
                <span class="muted ellipsis block meta">{domainOf(tab.url)}</span>
              </span>
            </a>
            <button class="icon remove" aria-label={t('entry.editLink', tab.title || domainOf(tab.url) || tab.url)} title={t('link.edit')} onclick={() => (linkEditing = index)}>
              <Icon name="link" size={13} />
            </button>
            <button
              class="icon remove"
              data-act="moveOut"
              aria-label={t('entry.moveOut', tab.title || domainOf(tab.url) || tab.url)}
              title={t('group.moveOut')}
              onclick={(e) => void moveOut(index, position, e.currentTarget)}
            >
              <Icon name="arrow-out" size={13} />
            </button>
          </div>
        {/each}
      </div>
    {:else}
      <div class="icons" id={panelId}>
        {#each group.tabs.slice(0, MAX_ICONS) as tab}
          <a href={tab.url} title={tab.title}><Favicon url={tab.url} title={tab.title} size={18} /></a>
        {/each}
        {#if hidden > 0}<span class="muted more">+{hidden}</span>{/if}
      </div>
    {/if}
  </div>
</div>

{#if linkEditing !== null && group.tabs[linkEditing]}
  {@const index = linkEditing}
  <LinkDialog link={$state.snapshot(group.tabs[index]!)} onsave={(link) => saveLink(index, link)} oncancel={() => (linkEditing = null)} />
{/if}

<style>
  .group { display: flex; overflow: hidden; cursor: pointer; }
  .group.over { outline: 2px solid var(--accent); outline-offset: 1px; }
  .pin.on { color: var(--accent); }
  .stripe { width: 6px; flex: none; }
  .body { flex: 1; min-width: 0; padding: 10px 12px; }
  /* Wraps instead of overflowing when the window is narrow or the text is enlarged. */
  .head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .heading { flex: 1 1 8rem; min-width: 0; display: flex; margin: 0; font-size: inherit; }
  .title { flex: 1; min-width: 0; display: flex; align-items: center; gap: 4px; border: 0; padding: 2px 4px; margin-left: -4px; font-size: 15px; font-weight: 700; text-align: left; }
  .rename { flex: 1; padding: 3px 6px; font-size: 14px; }
  .icons { display: flex; align-items: center; gap: 4px; margin-top: 8px; }
  /* a pointer target of at least 24x24 (WCAG 2.5.8) around the 18px icon */
  .icons a { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; min-height: 24px; }
  .more { margin-left: 2px; }
  .list { margin-top: 6px; }
  .row.compact { padding-block: 2px; }
  .row.compact .meta { display: none; }
  .row.grab { cursor: grab; }
  .block { display: block; }
  .link { display: flex; align-items: center; gap: 10px; min-width: 0; }
  mark { background: color-mix(in srgb, var(--accent) 25%, transparent); color: inherit; border-radius: 2px; }
</style>
