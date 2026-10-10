<script lang="ts">
  import { t } from '@/lib/t';
  import { announce } from '@/lib/announce.svelte';
  import { notifyFailure } from '@/lib/undo.svelte';
  import { openOrSwitch } from '@/lib/open-page';
  import { logError } from '@/lib/error-log';
  import { onKeydown } from '@/lib/reorder';
  import {
    addNote,
    autoArchivedIds,
    clip,
    describeSaveError,
    domainOf,
    editStashedTab,
    formatFullDate,
    formatSavedAt,
    groupsWithPage,
    moveBeforeInPart,
    NOTE_MAX,
    pinnedFirst,
    setAnnotationNote,
    setPinned,
    stepInPart,
    tabMatches,
    tabsCount,
    urlTaken,
    type StashedGroup,
    type StashedGroupTab,
    type StashedTab,
  } from '@/lib/shelf';
  import { submitKeyLabel } from '@/lib/platform';
  import { stashedGroupsItem, stashedTabsItem, updateItem } from '@/lib/shelf-storage';
  import { addTabToGroup, deleteAnnotation, deleteTabs } from '@/lib/shelf-actions';
  import { openUrls } from '@/lib/open-tabs';
  import { TAB_DRAG_TYPE } from '@/lib/drag';
  import { stored } from '@/lib/stored.svelte';
  import { cleanDensity } from '@/lib/density';
  import { useSetting } from '@/lib/settings.svelte';
  import Favicon from '@/lib/ui/Favicon.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import LinkDialog from './LinkDialog.svelte';

  const tabs = stored(stashedTabsItem, []);
  const groups = stored(stashedGroupsItem, []);
  const densitySetting = useSetting('shelfDensity');
  const density = $derived(cleanDensity(densitySetting.value));
  const compact = $derived(density === 'compact');
  const detailed = $derived(density === 'detailed');

  let { query = '' }: { query?: string } = $props();

  // Pinned tabs first; inside both parts the order is the one the user gave.
  const shown = $derived(pinnedFirst(tabs.value.filter((tab) => tabMatches(tab, query))));

  /** Selection mode: tick tabs, then open or delete them together. Acts only on the tabs shown (see below). */
  let selecting = $state(false);
  let picked = $state<string[]>([]);
  /** Selected tabs that are still on the list and in the search result. */
  const chosen = $derived(shown.filter((tab) => picked.includes(tab.id)).map((tab) => tab.id));
  const autoIds = $derived(autoArchivedIds(shown));
  const allChosen = $derived(shown.length > 0 && chosen.length === shown.length);

  const togglePick = (id: string) => (picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const pickAll = () => (picked = allChosen ? [] : shown.map((tab) => tab.id));
  function endSelecting() {
    selecting = false;
    picked = [];
  }
  const urlsOf = (ids: string[]) => shown.filter((tab) => ids.includes(tab.id)).map((tab) => tab.url);

  async function openMany(urls: string[]) {
    const n = await openUrls(urls);
    announce(t('bulk.opened', tabsCount(n)));
  }

  function removeMany(ids: string[]) {
    endSelecting();
    void deleteTabs(ids);
  }

  /** Titles of the groups that hold this page, joined for the "Also in" line. */
  const groupNames = (url: string): string =>
    groupsWithPage(groups.value, url)
      .map((g) => g.title || t('common.untitled'))
      .join(', ');

  /** Entries whose quotes and notes are shown in full; the rest show a one-line preview. */
  let opened = $state<string[]>([]);
  /** The note being written: one annotation of a tab by position, or a new one ('new'). */
  let editing = $state<{ id: string; at: number | 'new' } | null>(null);
  let draft = $state('');
  let error = $state('');
  let linkEditing = $state<string | null>(null);
  /** Ids of the tab being dragged and of the tab under the pointer. */
  let dragFrom = $state<string | null>(null);
  let dropAt = $state<string | null>(null);
  /** Positions in a filtered list are misleading, so reordering is off while searching. */
  const reorderable = $derived(query.trim() === '' && !selecting);

  function drop(event: DragEvent, id: string) {
    event.preventDefault();
    const from = dragFrom; // the update runs later, after the drag state below is reset
    dragFrom = dropAt = null;
    if (from !== null && from !== id) void updateItem(stashedTabsItem, (list) => moveBeforeInPart(list, from, id));
  }

  /** The control to focus once the list is drawn again: moving a focused item drops the focus. */
  let refocus: HTMLElement | null = null;
  $effect(() => {
    void tabs.value;
    const node = refocus;
    refocus = null;
    if (node?.isConnected) node.focus();
  });

  /** Moves a tab one place up (-1) or down (+1), from the keyboard or the buttons, and says where it is. */
  function step(id: string, delta: -1 | 1, from: HTMLElement) {
    const list = pinnedFirst(tabs.value);
    const index = list.findIndex((tab) => tab.id === id);
    if (index === -1) return;
    const title = list[index]!.title || list[index]!.url;
    if (stepInPart(tabs.value, id, delta) === tabs.value) {
      announce(delta < 0 ? t('reorder.atStart', title) : t('reorder.atEnd', title));
      return;
    }
    refocus = from;
    void updateItem(stashedTabsItem, (current) => stepInPart(current, id, delta));
    announce(t('reorder.moved', title, index + delta + 1, list.length));
  }

  /** Alt+ArrowUp / Alt+ArrowDown move the tab; typing in a note keeps its own keys. */
  function moveKey(event: KeyboardEvent, id: string) {
    if (!reorderable || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if ((event.target as HTMLElement).closest('textarea, input')) return;
    const delta = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    step(id, delta, event.target as HTMLElement);
  }

  async function saveLink(id: string, link: StashedGroupTab): Promise<string | undefined> {
    let taken = false;
    try {
      await updateItem(stashedTabsItem, (list) => {
        taken = urlTaken(list, id, link.url);
        return taken ? list : editStashedTab(list, id, link);
      });
    } catch (e) {
      void logError('newtab', e);
      return describeSaveError(e);
    }
    if (taken) return t('link.exists');
    linkEditing = null;
  }

  const toggle = (id: string) => (opened = opened.includes(id) ? opened.filter((x) => x !== id) : [...opened, id]);

  /** The name of an entry for the labels of its buttons: its title, else its address. */
  const label = (tab: StashedTab): string => tab.title || domainOf(tab.url) || tab.url;

  const remove = (id: string) => void deleteTabs([id]);

  const pin = (tab: StashedTab) => void updateItem(stashedTabsItem, (list) => setPinned(list, tab.id, !tab.pinned));

  const change = (id: string, fn: (tab: StashedTab) => StashedTab) =>
    updateItem(stashedTabsItem, (list) => list.map((tab) => (tab.id === id ? fn(tab) : tab)));

  /** The text the editor was opened with, to tell an unchanged note from an edited one. */
  let original = '';

  function edit(id: string, at: number | 'new', note: string | undefined) {
    editing = { id, at };
    original = note ?? '';
    draft = note ?? '';
    error = '';
    if (!opened.includes(id)) opened = [...opened, id];
  }

  async function saveNote() {
    const current = editing;
    if (!current) return;
    const { id, at } = current;
    const text = draft;
    try {
      await change(id, (tab) => (at === 'new' ? addNote(tab, text) : setAnnotationNote(tab, at, text)));
      // A click on another pencil may have opened a different editor meanwhile: leave that one open.
      if (editing === current) editing = null;
    } catch (e) {
      void logError('newtab', e);
      error = describeSaveError(e);
    }
  }

  /**
   * A click anywhere outside the editor closes it. A changed, non-empty note is saved (the user typed it, so
   * it is not thrown away); an empty or unchanged one is just closed. Escape and "Cancel" still discard.
   */
  function leaveEditor() {
    if (!editing) return;
    const keep = draft.trim() !== '' && draft !== original;
    if (!keep) {
      editing = null;
      return;
    }
    void saveNote().then(() => {
      if (!error) announce(t('note.saved'));
    });
  }

  $effect(() => {
    if (!editing) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('.editor')) return;
      leaveEditor();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  });

  /** The tab whose "move to a group" list is open. */
  let moving = $state<string | null>(null);

  $effect(() => {
    if (moving === null) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('.mover, [data-act="moveToGroup"]')) return;
      moving = null;
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  });

  async function moveToGroup(tab: StashedTab, group: StashedGroup) {
    moving = null;
    const name = group.title || t('common.untitled');
    const result = await addTabToGroup(tab.id, group.id);
    if (result === 'added') announce(t('dnd.added', name));
    else if (result === 'duplicate') notifyFailure(t('dnd.duplicate', name));
  }

  const dropAnnotation = (id: string, at: number) => {
    editing = null;
    void deleteAnnotation(id, at);
  };

  const isEditing = (id: string, at: number | 'new') => editing?.id === id && editing.at === at;

  /** Moves the keyboard focus into the list of groups when it opens (only the first button asks). */
  const focusFirst = (node: HTMLElement) => {
    if (node === node.parentElement?.querySelector('button')) node.focus();
  };

  const focusOnMount = (node: HTMLTextAreaElement) => {
    node.focus();
    node.setSelectionRange(node.value.length, node.value.length);
  };
</script>

{#snippet editor()}
  <div class="editor">
    <textarea
      bind:value={draft}
      use:focusOnMount
      maxlength={NOTE_MAX}
      placeholder={t('note.placeholder')}
      aria-label={t('note.label')}
      onkeydown={(e) => {
        if (e.key === 'Escape') editing = null;
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void saveNote();
      }}
    ></textarea>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <span class="muted">{t('stashed.counter', draft.length, NOTE_MAX, submitKeyLabel())}</span>
      <button onclick={() => (editing = null)}>{t('common.cancel')}</button>
      <button class="primary" onclick={saveNote}>{t('common.save')}</button>
    </div>
  </div>
{/snippet}

{#if shown.length > 0}
  <div class="bar">
    <div class="muted label">{t('stashed.title')}</div>
    <div class="tools" role="group" aria-label={t('bulk.tools')}>
      {#if selecting}
        <span class="muted" role="status">{t('bulk.selected', chosen.length)}</span>
        <button onclick={pickAll}>{allChosen ? t('bulk.none') : t('bulk.all')}</button>
        <button disabled={chosen.length === 0} onclick={() => void openMany(urlsOf(chosen))}>{t('bulk.open')}</button>
        <button class="danger" disabled={chosen.length === 0} onclick={() => removeMany(chosen)}>{t('bulk.delete')}</button>
        <button onclick={endSelecting}>{t('bulk.done')}</button>
      {:else}
        <button onclick={() => void openMany(shown.map((tab) => tab.url))}>{t('bulk.openAll', shown.length)}</button>
        {#if autoIds.length > 0}
          <button onclick={() => removeMany(autoIds)}>{t('bulk.clearAuto', autoIds.length)}</button>
        {/if}
        <button onclick={() => (selecting = true)}>{t('bulk.select')}</button>
      {/if}
    </div>
  </div>
  <div role="list">
    {#each shown as tab (tab.id)}
      <div
        class="item"
        role="listitem"
        data-shelf-kind="tab"
        data-shelf-id={tab.id}
        class:compact
        class:detailed
        class:over={dropAt === tab.id && dragFrom !== tab.id}
        class:dragging={dragFrom === tab.id}
        ondragover={(e) => {
          if (dragFrom === null) return;
          e.preventDefault();
          dropAt = tab.id;
        }}
        ondrop={(e) => drop(e, tab.id)}
        ondragend={() => (dragFrom = dropAt = null)}
        use:onKeydown={(e) => moveKey(e, tab.id)}
      >
        <div
          class="row"
          role="group"
          class:grab={reorderable}
          draggable={reorderable ? 'true' : 'false'}
          ondragstart={(e) => {
            if (!reorderable) {
              e.preventDefault();
              return;
            }
            dragFrom = tab.id;
            e.dataTransfer!.effectAllowed = 'move';
            e.dataTransfer!.setData('text/plain', tab.id);
            e.dataTransfer!.setData(TAB_DRAG_TYPE, tab.id);
          }}
        >
          {#if selecting}
            <input
              class="pick"
              type="checkbox"
              checked={picked.includes(tab.id)}
              onchange={() => togglePick(tab.id)}
              aria-label={t('bulk.pick', tab.title || tab.url)}
            />
          {/if}
          <a class="grow link" data-act="open" href={tab.url} draggable="false" onclick={(e) => openOrSwitch(e, tab.url)}>
            <Favicon url={tab.url} title={tab.title} size={compact ? 18 : 24} />
            <span class="grow">
              <span class="ellipsis block">{tab.title}</span>
              <span class="muted ellipsis block meta" title={formatFullDate(tab.savedAt)}>
                {domainOf(tab.url)} · {formatSavedAt(tab.savedAt)}{tab.source === 'auto' ? ` · ${t('stashed.auto')}` : ''}
              </span>
              {#if groupNames(tab.url)}
                <span class="muted ellipsis block also">{t('stashed.inGroup', groupNames(tab.url))}</span>
              {/if}
              {#if detailed && !opened.includes(tab.id)}
                {@const quote = tab.annotations?.find((a) => a.quote)?.quote}
                {@const note = tab.annotations?.find((a) => a.note)?.note}
                {#if quote}<span class="clip-quote">{quote}</span>{/if}
                {#if note}<span class="clip-note">{note}</span>{/if}
              {/if}
            </span>
          </a>
          {#if reorderable}
            <button class="icon remove" data-act="up" aria-label={t('entry.moveUp', label(tab))} title={t('reorder.up')} onclick={(e) => step(tab.id, -1, e.currentTarget)}>
              <span class="flip"><Icon name="chevron-down" size={13} /></span>
            </button>
            <button class="icon remove" data-act="down" aria-label={t('entry.moveDown', label(tab))} title={t('reorder.down')} onclick={(e) => step(tab.id, 1, e.currentTarget)}>
              <Icon name="chevron-down" size={13} />
            </button>
          {/if}
          <button
            class="icon remove"
            class:on={tab.pinned}
            data-act="pin"
            aria-label={t('entry.pin', label(tab))}
            aria-pressed={!!tab.pinned}
            title={tab.pinned ? t('pin.unpin') : t('pin.pin')}
            onclick={() => pin(tab)}
          >
            <Icon name="pin" size={13} />
          </button>
          {#if groups.value.length > 0}
            <button
              class="icon remove"
              data-act="moveToGroup"
              aria-label={t('entry.moveToGroup', label(tab))}
              aria-expanded={moving === tab.id}
              aria-controls={`mover-${tab.id}`}
              title={t('group.moveHere')}
              onclick={() => (moving = moving === tab.id ? null : tab.id)}
            >
              <Icon name="folder" size={13} />
            </button>
          {/if}
          <button class="icon remove" data-act="editLink" aria-label={t('entry.editLink', label(tab))} title={t('link.edit')} onclick={() => (linkEditing = tab.id)}>
            <Icon name="link" size={13} />
          </button>
          <button class="icon remove" data-act="addNote" aria-label={t('entry.addNote', label(tab))} title={t('stashed.addNote')} onclick={() => edit(tab.id, 'new', undefined)}>
            <Icon name="pencil" size={13} />
          </button>
          <button class="icon remove" data-act="remove" aria-label={t('entry.remove', label(tab))} title={t('stashed.remove')} onclick={() => remove(tab.id)}>
            <Icon name="x" size={14} />
          </button>
        </div>

        {#if moving === tab.id}
          <div
            class="mover"
            id={`mover-${tab.id}`}
            role="group"
            aria-label={t('group.moveTo')}
            use:onKeydown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              moving = null;
              document.querySelector<HTMLElement>(`[data-shelf-id="${tab.id}"] [data-act="moveToGroup"]`)?.focus();
            }}
          >
            <span class="muted">{t('group.moveTo')}</span>
            {#each groups.value as group (group.id)}
              <button use:focusFirst onclick={() => void moveToGroup(tab, group)}>{group.title || t('common.untitled')}</button>
            {/each}
          </div>
        {/if}

        {#if tab.annotations?.length}
          <button
            class="peek"
            aria-expanded={opened.includes(tab.id)}
            onclick={() => toggle(tab.id)}
            title={opened.includes(tab.id) ? t('stashed.collapse') : t('stashed.expand')}
          >
            <Icon name={opened.includes(tab.id) ? 'chevron-down' : 'chevron-right'} size={12} />
            {#if tab.annotations.some((a) => a.quote)}<span class="chip">{t('stashed.quote')}</span>{/if}
            {#if tab.annotations.some((a) => a.note)}<span class="chip">{t('stashed.note')}</span>{/if}
            {#if !opened.includes(tab.id)}
              <span class="preview ellipsis">{tab.annotations[0]?.note ?? tab.annotations[0]?.quote}</span>
            {/if}
          </button>
        {/if}

        {#if opened.includes(tab.id)}
          {#each tab.annotations ?? [] as annotation, at}
            <div class="ann" data-ann-tab={tab.id} data-ann-at={at}>
              {#if annotation.quote}
                <blockquote class="quote">{annotation.quote}</blockquote>
              {/if}
              {#if isEditing(tab.id, at)}
                {@render editor()}
              {:else if annotation.note}
                <p class="note">{annotation.note}</p>
              {/if}
              <div class="annact">
                <button class="icon" data-act="editNote" aria-label={annotation.note ? t('entry.editNote', label(tab)) : t('entry.addNote', label(tab))} title={annotation.note ? t('stashed.editNote') : t('stashed.addNote')} onclick={() => edit(tab.id, at, annotation.note)}>
                  <Icon name="pencil" size={12} />
                </button>
                <button class="icon" data-act="removeAnnotation" aria-label={t('entry.removeAnnotation', label(tab))} title={t('stashed.removeAnnotation')} onclick={() => dropAnnotation(tab.id, at)}>
                  <Icon name="x" size={12} />
                </button>
              </div>
            </div>
          {/each}
          {#if isEditing(tab.id, 'new')}
            {@render editor()}
          {/if}
        {/if}
      </div>
    {/each}
  </div>
{/if}

{#each tabs.value.filter((x) => x.id === linkEditing) as tab (tab.id)}
  <LinkDialog link={{ url: tab.url, title: tab.title }} onsave={(link) => saveLink(tab.id, link)} oncancel={() => (linkEditing = null)} />
{/each}

<style>
  .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; margin: 4px 0; }
  .label { margin: 0 0 0 8px; }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; }
  .tools button { padding: 3px 9px; }
  .tools .danger { color: var(--danger); }
  .pick { flex: none; width: auto; margin: 0; }
  .row .remove.on { opacity: 1; color: var(--accent); }
  .block { display: block; }
  .item { border-radius: 8px; }
  .item.dragging { opacity: 0.4; }
  .item.over { box-shadow: inset 0 0 0 2px var(--accent); }
  /* compact: one line per tab; quotes and notes stay in storage and are not offered here */
  .item.compact .row { padding-block: 2px; }
  .item.compact .meta, .item.compact .also, .item.compact .peek, .item.compact .ann { display: none; }
  /* detailed: the first quote and note show under the title, the peek keeps only its chips */
  .item.detailed .preview { display: none; }
  .clip-quote, .clip-note {
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
    overflow-wrap: anywhere; font-size: 13px; margin-top: 2px;
  }
  .clip-quote { padding-left: 8px; border-left: 3px solid var(--accent); color: var(--secondary); font-style: italic; }
  .clip-note { color: var(--text); }
  .row.grab { cursor: grab; }
  .flip { display: inline-flex; transform: rotate(180deg); }
  .link { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .peek {
    display: flex; align-items: center; gap: 6px; width: calc(100% - 42px); margin: 2px 8px 4px 42px;
    border: 0; padding: 2px 4px; text-align: left; color: var(--muted); font-size: 12px;
  }
  .peek:hover { color: var(--text); background: var(--hover); }
  .chip { flex: none; border: 1px solid var(--border-strong); border-radius: 10px; padding: 0 7px; font-size: 11px; }
  .preview { min-width: 0; color: var(--secondary); }
  .quote, .note, .editor { margin: 0 8px 8px 42px; }
  .mover { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 8px 8px 42px; font-size: 13px; }
  .mover button { padding: 2px 9px; }
  .quote {
    padding: 2px 8px; border-left: 3px solid var(--accent); max-height: 160px; overflow: auto;
    color: var(--secondary); font-style: italic; white-space: pre-wrap; overflow-wrap: anywhere;
  }
  .ann { position: relative; }
  .annact { position: absolute; top: -2px; right: 8px; display: flex; opacity: 0; }
  .ann:hover .annact, .ann:focus-within .annact { opacity: 1; }
  .ann + .ann { margin-top: 4px; }
  .note { max-height: 200px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
  .editor { display: grid; gap: 6px; }
  textarea {
    font: inherit; color: var(--text); background: var(--card); resize: vertical; min-height: 60px;
    border: 1px solid var(--border-strong); border-radius: 8px; padding: 8px;
  }
  .actions { display: flex; align-items: center; gap: 8px; }
  .actions .muted { flex: 1; }
  .primary { background: var(--accent-solid); border-color: var(--accent-solid); color: var(--on-solid); }
  .primary:hover { background: var(--accent-solid); filter: brightness(1.1); }
  .error { margin: 0; color: var(--danger); }
</style>
