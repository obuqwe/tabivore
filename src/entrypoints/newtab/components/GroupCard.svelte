<script lang="ts">
  import { tick } from 'svelte';
  import { cubicOut } from 'svelte/easing';
  import { slide } from 'svelte/transition';
  import { prefersReducedMotion } from '@/lib/motion';
  import { t } from '@/lib/t';
  import { command } from '@/lib/api';
  import { logError } from '@/lib/error-log';
  import { colorOf, describeSaveError, domainOf, formatFullDate, formatSavedAt, highlightParts, renameGroup, setPinned, tabsCount, visibleGroupTabs, type StashedGroup, type StashedGroupTab } from '@/lib/shelf';
  import { applyGroupLinkEdit, type EditStatus } from '@/lib/shelf-edit';
  import { stashedGroupsItem, updateItem } from '@/lib/shelf-storage';
  import { addTabToGroup, deleteGroup, moveLinkToGroup, moveOutOfGroup } from '@/lib/shelf-actions';
  import { announce } from '@/lib/announce.svelte';
  import { saveOrNotify } from '@/lib/undo.svelte';
  import { fallback, whenDrawn } from '@/lib/shelf-focus';
  import { openOrSwitch } from '@/lib/open-page';
  import { isLinkDrag, isLinkDragFrom, isTabDrag, LINK_DRAG_TYPE, linkDragData, linkSourceType, onDragFinished, parseLinkDrag, TAB_DRAG_TYPE } from '@/lib/drag';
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

  /** Opening and closing: the height eases and the content fades; with reduced motion it is instant. */
  function unfold(node: Element) {
    const duration = prefersReducedMotion() ? 0 : 220;
    const base = slide(node, { duration, easing: cubicOut });
    const height = base.css!;
    return { ...base, css: (t: number, u: number) => `${height(t, u)} opacity: ${t};` };
  }
  let renaming = $state(false);
  let name = $state('');
  /** The link being edited: its place and the link as it was when the editor opened (the group may change meanwhile). */
  let linkEditing = $state<{ index: number; link: StashedGroupTab } | null>(null);
  let card = $state<HTMLElement>();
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

  async function saveLink(index: number, expectedUrl: string, link: StashedGroupTab): Promise<string | undefined> {
    const outcome = { status: 'missing' as EditStatus };
    try {
      // The group is read from storage, so a change made meanwhile (a rename, a re-stash) is not undone, and
      // the link is looked up again: it is only changed when it is still the one the editor was opened for.
      await updateItem(stashedGroupsItem, (list) => {
        const result = applyGroupLinkEdit(list, group.id, index, expectedUrl, link);
        outcome.status = result.status;
        return result.list;
      });
    } catch (e) {
      void logError('newtab', e);
      return describeSaveError(e);
    }
    if (outcome.status !== 'ok') return t('link.changed');
    linkEditing = null;
  }

  /** The name of the group for the labels of its buttons. */
  const groupName = $derived(group.title || t('common.untitled'));

  const hidden = $derived(Math.max(0, group.tabs.length - MAX_ICONS));

  let choosing = $state(false);
  let opening = $state(false);
  async function open(mode?: 'tabs' | 'group') {
    if (opening) return;
    opening = true;
    const result = await command({ type: 'restore-group', id: group.id, mode });
    opening = false;
    choosing = !!result.chooseGroupMode;
    if (!result.ok) onerror(result.error || t('err.generic'));
  }

  /**
   * A click anywhere on the card, not only on the title, opens or closes it. Buttons, links and the
   * name field keep their own behaviour, and so does selecting text; the title button remains the
   * keyboard way in.
   */
  function toggleFromCard(event: MouseEvent) {
    // While searching the card is shown open whatever its state is, so the click would change a hidden one.
    if (searching) return;
    // The list and its rows are not the card's empty place: a slip beside a link must not close the group.
    if ((event.target as Element).closest('a, button, input, .list, .row')) return;
    if (window.getSelection()?.toString()) return;
    expanded = !expanded;
  }

  function startRename() {
    name = group.title;
    renaming = true;
  }

  /** The "rename" button gets the focus back when the field was left by the keyboard (the field takes it away when it goes). */
  async function focusRenameButton() {
    await tick();
    card?.querySelector<HTMLElement>('[data-act="rename"]')?.focus();
  }

  /** Only the title changes, and only of the group that is stored now: it is not written back whole, so a group removed meanwhile stays removed. */
  async function finishRename(fromKeyboard = false) {
    if (!renaming) return;
    renaming = false;
    const title = name.trim();
    const changed = !!title && title !== group.title;
    const saved = !changed || (await saveOrNotify(() => updateItem(stashedGroupsItem, (list) => renameGroup(list, group.id, title))));
    if (fromKeyboard && saved) await focusRenameButton();
  }

  const remove = () => void deleteGroup(group.id);

  const pin = () => void saveOrNotify(() => updateItem(stashedGroupsItem, (list) => setPinned(list, group.id, !group.pinned)));

  /** Open the links the search found, in background tabs (the whole group opens with the Open button). */
  async function openFound() {
    if (opening) return;
    opening = true;
    try {
      const n = await openUrls(rows.map((row) => row.tab.url));
      announce(t('bulk.opened', tabsCount(n)));
    } finally {
      opening = false;
    }
  }

  /** A tab dragged from the shelf's list onto the card joins the group. */
  let over = $state(false);
  // A drag can end without this card hearing of it (dropped elsewhere, Escape): the highlight must not stay.
  $effect(() => {
    if (!over) return;
    return onDragFinished(() => (over = false));
  });
  async function dropTab(event: DragEvent) {
    event.preventDefault();
    over = false;
    const link = parseLinkDrag(event.dataTransfer?.getData(LINK_DRAG_TYPE));
    if (link) {
      // A link dragged out of another open group; dropped on its own group it stays where it is.
      const name = group.title || t('common.untitled');
      const result = await moveLinkToGroup(link.groupId, link.index, group.id, link.url);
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
    else if (result === 'missing') onerror(t('dnd.tabGone'));
  }

  /** Take a link out of the group; the focus stays on the next "take out" button, else moves to the shelf search. */
  async function moveOut(index: number, position: number, from: HTMLElement, url: string) {
    const card = from.closest('[data-shelf-kind="group"]');
    const before = card ? card.querySelectorAll('[data-act="moveOut"]').length : 0;
    const result = await moveOutOfGroup(group.id, index, url);
    if (result === 'missing') onerror(t('dnd.gone'));
    if (result !== 'moved') return;
    // The list is redrawn when the storage reports the change, which is later than a tick.
    whenDrawn(() => {
      if (card?.isConnected) {
        const left = [...card.querySelectorAll<HTMLElement>('[data-act="moveOut"]')];
        if (left.length >= before) return false; // not redrawn yet
        const active = document.activeElement;
        if (active && active !== document.body && active.isConnected) return true; // the user moved on
        (left[Math.min(position, left.length - 1)] ?? fallback())?.focus();
        return true;
      }
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) fallback()?.focus();
      return true;
    });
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
  bind:this={card}
  data-shelf-kind="group"
  data-shelf-id={group.id}
  role="presentation"
  onclick={toggleFromCard}
  ondragover={(e) => {
    if (isLinkDrag(e)) {
      // Dropped on its own group a link stays where it is: no highlight and no drop there.
      if (isLinkDragFrom(e, group.id)) {
        over = false;
        return;
      }
    } else if (!isTabDrag(e)) return;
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
          onblur={() => void finishRename()}
          onkeydown={(e) => {
            if (e.key === 'Enter') void finishRename(true);
            if (e.key === 'Escape') {
              renaming = false;
              void focusRenameButton();
            }
          }}
        />
      {:else}
        <h3 class="heading">
          <!-- while searching the list is open whatever the card's own state, so the button changes nothing -->
          <button id={titleId} class="title" data-act="toggle" onclick={() => !searching && (expanded = !expanded)} aria-disabled={searching} aria-expanded={showList} aria-controls={panelId}>
            <span class="chevron" class:open={showList}><Icon name="chevron-right" size={14} /></span>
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
      <button data-act="open" aria-label={t('entry.groupOpen', groupName)} disabled={opening} onclick={() => void open()}>{t('common.open')}</button>
    </div>

    {#if choosing}
      <div class="head choice">
        <p>{t('group.chooseMode')}</p>
        <button class="primary" disabled={opening} onclick={() => void open('tabs')}>{t('group.asTabs')}</button>
        <button disabled={opening} onclick={() => void open('group')}>{t('group.asNew')}</button>
        <button onclick={() => (choosing = false)}>{t('common.cancel')}</button>
      </div>
    {/if}

    <!-- Always drawn and folded by its own height and opacity, so the icons stay where they are while the list opens. -->
    <div class="fold" class:shut={showList} inert={showList} aria-hidden={showList}>
      <div class="fold-inner">
        <div class="icons" id={showList ? undefined : panelId}>
          {#each group.tabs.slice(0, MAX_ICONS) as tab}
            <!-- Out of the tab order: the title button opens the list, which has the same links with their names. -->
            <a href={tab.url} title={tab.title} tabindex="-1" aria-label={tab.title || domainOf(tab.url) || tab.url} onauxclick={(e) => openOrSwitch(e, tab.url)} onclick={(e) => openOrSwitch(e, tab.url)}><Favicon url={tab.url} title={tab.title} size={18} /></a>
          {/each}
          {#if hidden > 0}<span class="muted more">+{hidden}</span>{/if}
        </div>
      </div>
    </div>

    {#if showList}
      <div class="list" id={panelId} transition:unfold>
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
              e.dataTransfer!.setData(LINK_DRAG_TYPE, linkDragData(group.id, index, tab.url));
              e.dataTransfer!.setData(linkSourceType(group.id), group.id);
            }}
          >
            <a class="grow link" href={tab.url} draggable="false" onauxclick={(e) => openOrSwitch(e, tab.url)} onclick={(e) => openOrSwitch(e, tab.url)}>
              <Favicon url={tab.url} title={tab.title} size={20} />
              <span class="grow">
                <span class="ellipsis block">{@render marked(tab.title)}</span>
                <span class="muted ellipsis block meta">{domainOf(tab.url)}</span>
              </span>
            </a>
            <button class="icon remove" aria-label={t('entry.editLink', tab.title || domainOf(tab.url) || tab.url)} title={t('link.edit')} onclick={() => (linkEditing = { index, link: { url: tab.url, title: tab.title } })}>
              <Icon name="link" size={13} />
            </button>
            <button
              class="icon remove"
              data-act="moveOut"
              aria-label={t('entry.moveOut', tab.title || domainOf(tab.url) || tab.url)}
              title={t('group.moveOut')}
              onclick={(e) => void moveOut(index, position, e.currentTarget, tab.url)}
            >
              <Icon name="arrow-out" size={13} />
            </button>
          </div>
        {/each}
      </div>
    {/if}
  </div>
</div>

{#if linkEditing}
  {@const editing = linkEditing}
  <LinkDialog link={editing.link} onsave={(link) => saveLink(editing.index, editing.link.url, link)} oncancel={() => (linkEditing = null)} />
{/if}

<style>
  .group { display: flex; overflow: hidden; cursor: pointer; }
  .group.over { outline: 2px solid var(--accent); outline-offset: 1px; }
  .pin.on { color: var(--accent); }
  .stripe { width: 6px; flex: none; }
  .body { flex: 1; min-width: 0; padding: 10px 12px; }
  /* Wraps instead of overflowing when the window is narrow or the text is enlarged. */
  .head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .choice p { width: 100%; margin: 6px 0 0; }
  .heading { flex: 1 1 8rem; min-width: 0; display: flex; margin: 0; font-size: inherit; }
  .title { flex: 1; min-width: 0; display: flex; align-items: center; gap: 4px; border: 0; padding: 2px 4px; margin-left: -4px; font-size: 16px; font-weight: 800; text-align: left; }
  .chevron { display: inline-flex; flex: none; transition: transform 0.18s ease; }
  .chevron.open { transform: rotate(90deg); }
  .rename { flex: 1; padding: 3px 6px; font-size: 15px; }
  /* 1fr -> 0fr animates the row's height from its content to nothing without measuring it */
  .fold { display: grid; grid-template-rows: 1fr; transition: grid-template-rows 0.22s cubic-bezier(0.33, 1, 0.68, 1), opacity 0.22s ease; }
  .fold.shut { grid-template-rows: 0fr; opacity: 0; }
  .fold-inner { overflow: hidden; min-height: 0; }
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
