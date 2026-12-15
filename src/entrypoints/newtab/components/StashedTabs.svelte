<script lang="ts">
  import { t } from '@/lib/t';
  import { announce } from '@/lib/announce.svelte';
  import { notifyFailure, saveOrNotify } from '@/lib/undo.svelte';
  import { openOrSwitch } from '@/lib/open-page';
  import { logError } from '@/lib/error-log';
  import { onKeydown } from '@/lib/reorder';
  import { tick } from 'svelte';
  import {
    autoArchivedIds,
    canStepInPart,
    clip,
    describeSaveError,
    domainOf,
    editStashedTab,
    formatFullDate,
    formatSavedAt,
    moveBeforeInPart,
    NOTE_MAX,
    pinnedFirst,
    setPinned,
    stepInPart,
    tabMatches,
    tabsCount,
    urlTaken,
    type Annotation,
    type StashedGroup,
    type StashedGroupTab,
    type StashedTab,
  } from '@/lib/shelf';
  import { submitKeyLabel } from '@/lib/platform';
  import { stashedGroupsItem, stashedTabsItem, updateItem } from '@/lib/shelf-storage';
  import { addTabToGroup, deleteAnnotation, deleteTabs } from '@/lib/shelf-actions';
  import { applyNoteEdit, editingAfterRemoval, groupNamesByPage, pageKey } from '@/lib/shelf-edit';
  import { OPEN_CONFIRM_AT, openUrls } from '@/lib/open-tabs';
  import { onDragFinished, TAB_DRAG_TYPE } from '@/lib/drag';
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
  /** The "select all" box shows a dash while only some of the tabs are ticked. */
  const mixed = (node: HTMLInputElement, value: boolean) => {
    node.indeterminate = value;
    return { update: (next: boolean) => (node.indeterminate = next) };
  };
  function endSelecting() {
    selecting = false;
    picked = [];
  }
  const urlsOf = (ids: string[]) => shown.filter((tab) => ids.includes(tab.id)).map((tab) => tab.url);

  // Nothing left to select (the last tab was removed, or the search matches none): leave the selection mode.
  $effect(() => {
    if (selecting && shown.length === 0) endSelecting();
  });

  /** The addresses waiting for the user's yes: opening dozens of tabs at once is asked about first. */
  let confirmOpen = $state<string[] | null>(null);
  $effect(() => {
    void shown;
    void chosen;
    void query;
    void selecting;
    confirmOpen = null;
  });
  let openBusy = $state(false);

  async function openMany(urls: string[], confirmed = false) {
    if (openBusy || urls.length === 0) return;
    if (urls.length > OPEN_CONFIRM_AT && !confirmed) {
      confirmOpen = urls;
      return;
    }
    confirmOpen = null;
    openBusy = true;
    try {
      const n = await openUrls(urls);
      announce(t('bulk.opened', tabsCount(n)));
    } finally {
      openBusy = false;
    }
  }

  function removeMany(ids: string[]) {
    endSelecting();
    void deleteTabs(ids);
  }

  /** Page -> titles of the groups that hold it, joined for the "Also in" line; built once per change of the groups. */
  const namesByPage = $derived(groupNamesByPage(groups.value, t('common.untitled')));
  const groupNames = (url: string): string => {
    const key = pageKey(url);
    return key === undefined ? '' : (namesByPage.get(key) ?? '');
  };

  /** Entries whose quotes and notes are shown in full; the rest show a one-line preview. */
  let opened = $state<string[]>([]);
  /** The note being written: one annotation of a tab by position, or a new one ('new'). */
  type Editing = { id: string; at: number | 'new'; savedIndex?: number; original: string; quote: string | undefined };
  let editing = $state<Editing | null>(null);
  let saving = $state(false);
  let draft = $state('');
  let error = $state('');
  let draftOutside = $state(false);
  let linkEditing = $state<string | null>(null);
  /** Ids of the tab being dragged and of the tab under the pointer. */
  let dragFrom = $state<string | null>(null);
  let dropAt = $state<string | null>(null);
  /** Positions in a filtered list are misleading, so reordering is off while searching. */
  // The arrows keep their place while selecting (hidden), so the titles are cut at the same width in both modes.
  const ordered = $derived(query.trim() === '');
  const reorderable = $derived(ordered && !selecting);

  // A drag can end without a row hearing of it (dropped elsewhere, Escape): the marks must not stay.
  $effect(() => {
    if (dragFrom === null) return;
    return onDragFinished(() => (dragFrom = dropAt = null));
  });

  /** A tab stays in its own part: pinned ones among the pinned, the others among the others (see moveBeforeInPart). */
  function canDropOn(id: string): boolean {
    if (dragFrom === null || dragFrom === id) return false;
    const from = tabs.value.find((x) => x.id === dragFrom);
    const to = tabs.value.find((x) => x.id === id);
    return !!from && !!to && !from.pinned === !to.pinned;
  }

  function drop(event: DragEvent, id: string) {
    event.preventDefault();
    const from = dragFrom; // the update runs later, after the drag state below is reset
    dragFrom = dropAt = null;
    if (from !== null && from !== id) void saveOrNotify(() => updateItem(stashedTabsItem, (list) => moveBeforeInPart(list, from, id)));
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
    const place = index + delta + 1;
    // Said and focused only once the move is written; a failure is reported next to the undo offers.
    void saveOrNotify(() => updateItem(stashedTabsItem, (current) => stepInPart(current, id, delta))).then((saved) => {
      if (saved) announce(t('reorder.moved', title, place, list.length));
      else if (refocus === from) refocus = null;
    });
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
    let found = false;
    try {
      await updateItem(stashedTabsItem, (list) => {
        found = list.some((x) => x.id === id);
        taken = urlTaken(list, id, link.url);
        return !found || taken ? list : editStashedTab(list, id, link);
      });
    } catch (e) {
      void logError('newtab', e);
      return describeSaveError(e);
    }
    if (!found) return t('link.changed');
    if (taken) return t('link.exists');
    linkEditing = null;
  }

  const toggle = (id: string) => (opened = opened.includes(id) ? opened.filter((x) => x !== id) : [...opened, id]);

  /** The name of an entry for the labels of its buttons: its title, else its address. */
  const label = (tab: StashedTab): string => tab.title || domainOf(tab.url) || tab.url;

  const remove = (id: string) => void deleteTabs([id]);

  const pin = (tab: StashedTab) => void saveOrNotify(() => updateItem(stashedTabsItem, (list) => setPinned(list, tab.id, !tab.pinned)));

  /** Does the open editor hold text that was typed and is not saved? */
  const unsaved = (): boolean => !!editing && draft.trim() !== '' && draft !== editing.original;

  function edit(id: string, at: number | 'new', annotation: Annotation | undefined) {
    // A note that could not be saved stays open with its error: another pencil must not wipe the text.
    if (editing && error && (editing.id !== id || editing.at !== at) && unsaved()) return;
    editing = { id, at, original: annotation?.note ?? '', quote: annotation?.quote };
    draft = annotation?.note ?? '';
    error = '';
    draftOutside = false;
    if (!opened.includes(id)) opened = [...opened, id];
  }

  /** Is this editor drawn: its tab is shown and the annotation it was opened on is still there? */
  function isEditorShown(ed: Editing): boolean {
    const tab = shown.find((x) => x.id === ed.id);
    return !!tab && (ed.at === 'new' || ed.at < (tab.annotations?.length ?? 0));
  }

  function closeEditor() {
    editing = null;
    draft = '';
    error = '';
    draftOutside = false;
  }

  /** Keep the text attached to its card when possible; if the target is gone, show a copyable draft outside it. */
  function keepDraft(current: Editing, text: string, message: string): false {
    if (editing !== current) {
      editing = current;
      draft = text;
    }
    error = message;
    const outside = !isEditorShown(current);
    const announce = outside && !draftOutside;
    draftOutside = outside;
    if (outside) {
      if (announce) notifyFailure(message);
    } else if (!opened.includes(current.id)) {
      opened = [...opened, current.id];
    }
    return false;
  }

  /**
   * Write the note. It goes to the annotation it was opened on (same quote) and nowhere else: when the tab
   * or the annotation is no longer there the text is not written, it stays in the editor with a message.
   * Returns whether it was written.
   */
  async function saveNote(): Promise<boolean> {
    const current = editing;
    if (!current || saving) return false;
    saving = true;
    const text = draft;
    const target = current.savedIndex ?? current.at;
    let addedIndex: number | undefined;
    const outcome = { status: 'missing' as 'ok' | 'missing' | 'changed' };
    try {
      await updateItem(stashedTabsItem, (list) => {
        if (current.savedIndex !== undefined) {
          const saved = list.find((tab) => tab.id === current.id)?.annotations?.[current.savedIndex];
          if (saved?.note !== current.original.trim()) {
            outcome.status = 'changed';
            return list;
          }
        }
        const result = applyNoteEdit(list, current.id, target, current.quote, text);
        if (target === 'new' && text.trim() && result.status === 'ok') {
          const annotations = result.list.find((tab) => tab.id === current.id)?.annotations;
          if (annotations?.length) addedIndex = annotations.length - 1;
        }
        outcome.status = result.status;
        return result.list;
      });
    } catch (e) {
      void logError('newtab', e);
      return keepDraft(current, text, describeSaveError(e));
    } finally {
      saving = false;
    }
    if (outcome.status === 'missing') {
      if (editing === current && draft.trim() !== '' && draft !== current.original) {
        return keepDraft(current, text, t('note.changed'));
      }
      if (editing === current) closeEditor();
      notifyFailure(t('note.changed'));
      return false;
    }
    if (outcome.status !== 'ok') return keepDraft(current, text, t('note.changed'));
    // The card may be deleted after the write but before this continuation runs: keep its text copyable.
    if (editing === current && !isEditorShown(current)) return keepDraft(current, text, t('note.changed'));
    // A click on another pencil, or text typed during a slow write, may have left a newer draft open.
    if (editing === current && draft === text) closeEditor();
    else if (editing === current) {
      // Keep the textarea focused. A second save updates the note just created instead of appending one.
      current.original = text;
      if (addedIndex !== undefined) current.savedIndex = addedIndex;
    }
    announce(t('note.saved'));
    return true;
  }

  /**
   * A click anywhere outside the editor closes it. A changed, non-empty note is saved (the user typed it, so
   * it is not thrown away); an empty or unchanged one is just closed. Escape and "Cancel" still discard.
   */
  function leaveEditor() {
    if (!editing) return;
    if (!unsaved()) {
      closeEditor();
      return;
    }
    void saveNote();
  }

  $effect(() => {
    if (!editing || draftOutside) return;
    if (!isEditorShown(editing)) {
      // A save already on its way reports its own outcome: no second message for the same text.
      if (saving) return;
      if (unsaved()) keepDraft(editing, draft, t('note.changed'));
      else closeEditor();
      return;
    }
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
    if (!groups.value.length) moving = null;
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
    if (result === 'added') {
      announce(t('dnd.added', name));
      return;
    }
    if (result === 'duplicate') notifyFailure(t('dnd.duplicate', name));
    else if (result === 'missing') notifyFailure(t('dnd.tabGone'));
    // The list of groups was closed with the button the focus was on: it goes back to that button.
    await tick();
    document.querySelector<HTMLElement>(`[data-shelf-kind="tab"][data-shelf-id="${CSS.escape(tab.id)}"] [data-act="moveToGroup"]`)?.focus();
  }

  /** Another annotation's open editor (and its text) is left alone; the one of this annotation closes. */
  const dropAnnotation = async (id: string, at: number, annotation: Annotation) => {
    if (await deleteAnnotation(id, at, annotation)) editing = editingAfterRemoval(editing, id, at);
  };

  const isEditing = (id: string, at: number | 'new') => !draftOutside && editing?.id === id && editing.at === at;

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
        if (e.key === 'Escape') closeEditor();
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          if (!e.repeat) void saveNote();
        }
      }}
    ></textarea>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <span class="muted">{t('stashed.counter', draft.length, NOTE_MAX, submitKeyLabel())}</span>
      <button onclick={closeEditor}>{t('common.cancel')}</button>
      <button class="primary" disabled={saving} onclick={saveNote}>{t('common.save')}</button>
    </div>
  </div>
{/snippet}

{#if shown.length > 0}
  <div class="bar">
    <!-- One line in both modes: the box that ticks every tab sits in the column of the row boxes. -->
    {#if selecting}
      <label class="pickall" title={allChosen ? t('bulk.none') : t('bulk.all')}>
        <input
          class="pick"
          type="checkbox"
          checked={allChosen}
          use:mixed={chosen.length > 0 && !allChosen}
          onchange={pickAll}
          aria-label={allChosen ? t('bulk.none') : t('bulk.all')}
        />
        <span class="muted" role="status">{t('bulk.selected', chosen.length)}</span>
      </label>
    {/if}
    <div class="tools" role="group" aria-label={t('bulk.tools')}>
      {#if selecting}
        <button disabled={chosen.length === 0 || openBusy} onclick={() => void openMany(urlsOf(chosen))}>{t('bulk.open')}</button>
        <button class="danger" disabled={chosen.length === 0} onclick={() => removeMany(chosen)}>{t('bulk.delete')}</button>
        <button onclick={endSelecting}>{t('bulk.done')}</button>
      {:else}
        <button disabled={openBusy} onclick={() => void openMany(shown.map((tab) => tab.url))}>{t('bulk.openAll', shown.length)}</button>
        {#if autoIds.length > 0}
          <button onclick={() => removeMany(autoIds)}>{t('bulk.clearAuto', autoIds.length)}</button>
        {/if}
        <button onclick={() => (selecting = true)}>{t('bulk.select')}</button>
      {/if}
    </div>
    {#if confirmOpen}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div class="confirm" role="group" aria-label={t('bulk.tools')} onkeydown={(e) => e.key === 'Escape' && (confirmOpen = null)}>
        <span>{t('bulk.confirmOpen', tabsCount(confirmOpen.length))}</span>
        <button class="primary" use:focusFirst disabled={openBusy} onclick={() => void openMany(confirmOpen ?? [], true)}>{t('common.open')}</button>
        <button onclick={() => (confirmOpen = null)}>{t('common.cancel')}</button>
      </div>
    {/if}
  </div>
  <div role="list">
    {#each shown as tab (tab.id)}
      {@const names = groupNames(tab.url)}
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
          // No drop here, no highlight: it is the pinned border or the tab itself.
          if (!canDropOn(tab.id)) {
            if (dropAt === tab.id) dropAt = null;
            return;
          }
          e.preventDefault();
          dropAt = tab.id;
        }}
        ondrop={(e) => drop(e, tab.id)}
        ondragleave={(e) => {
          if (dropAt === tab.id && !e.currentTarget.contains(e.relatedTarget as Node | null)) dropAt = null;
        }}
        ondragend={() => (dragFrom = dropAt = null)}
        use:onKeydown={(e) => moveKey(e, tab.id)}
      >
        <div
          class="row"
          role="group"
          class:selecting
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
          <!-- Always drawn so the row can slide aside for it; out of reach while not selecting. -->
          <span class="pickcol" inert={!selecting}>
            <input
              class="pick"
              type="checkbox"
              checked={picked.includes(tab.id)}
              onchange={() => togglePick(tab.id)}
              aria-label={t('bulk.pick', tab.title || tab.url)}
            />
          </span>
          <a
            class="grow link"
            data-act="open"
            href={tab.url}
            onauxclick={(e) => { if (!selecting) void openOrSwitch(e, tab.url); }}
            draggable="false"
            onclick={(e) => {
              // While selecting, a click on the tab ticks it instead of opening it.
              if (selecting) {
                e.preventDefault();
                togglePick(tab.id);
              } else openOrSwitch(e, tab.url);
            }}
          >
            <Favicon url={tab.url} title={tab.title} size={compact ? 18 : 24} />
            <span class="grow">
              <span class="ellipsis block">{tab.title}</span>
              <span class="muted ellipsis block meta" title={formatFullDate(tab.savedAt)}>
                {domainOf(tab.url)} · {formatSavedAt(tab.savedAt)}{tab.source === 'auto' ? ` · ${t('stashed.auto')}` : ''}
              </span>
              {#if names}
                <span class="muted ellipsis block also">{t('stashed.inGroup', names)}</span>
              {/if}
              {#if detailed && !opened.includes(tab.id)}
                {@const quote = tab.annotations?.find((a) => a.quote)?.quote}
                {@const note = tab.annotations?.find((a) => a.note)?.note}
                {#if quote}<span class="clip-quote">{quote}</span>{/if}
                {#if note}<span class="clip-note">{note}</span>{/if}
              {/if}
            </span>
          </a>
          {#if ordered}
            <button class="icon remove" class:held={selecting} inert={selecting} data-act="up" aria-label={t('entry.moveUp', label(tab))} aria-disabled={!canStepInPart(tabs.value, tab.id, -1)} title={t('reorder.up')} onclick={(e) => step(tab.id, -1, e.currentTarget)}>
              <span class="flip"><Icon name="chevron-down" size={13} /></span>
            </button>
            <button class="icon remove" class:held={selecting} inert={selecting} data-act="down" aria-label={t('entry.moveDown', label(tab))} aria-disabled={!canStepInPart(tabs.value, tab.id, 1)} title={t('reorder.down')} onclick={(e) => step(tab.id, 1, e.currentTarget)}>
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
                <button class="icon" data-act="editNote" aria-label={annotation.note ? t('entry.editNote', label(tab)) : t('entry.addNote', label(tab))} title={annotation.note ? t('stashed.editNote') : t('stashed.addNote')} onclick={() => edit(tab.id, at, annotation)}>
                  <Icon name="pencil" size={12} />
                </button>
                <button class="icon" data-act="removeAnnotation" aria-label={t('entry.removeAnnotation', label(tab))} title={t('stashed.removeAnnotation')} onclick={() => dropAnnotation(tab.id, at, annotation)}>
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

{#if draftOutside && editing}
  <section class="draft-outside" aria-label={t('note.label')}>
    <textarea readonly value={draft} aria-label={t('note.label')}></textarea>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button onclick={closeEditor}>{t('common.cancel')}</button>
    </div>
  </section>
{/if}

{#each tabs.value.filter((x) => x.id === linkEditing) as tab (tab.id)}
  <LinkDialog link={{ url: tab.url, title: tab.title }} onsave={(link) => saveLink(tab.id, link)} oncancel={() => (linkEditing = null)} />
{/each}

<style>
  .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; margin: 4px 0; padding-left: 8px; }
  .pickall { display: flex; align-items: center; gap: 10px; cursor: pointer; }
  .confirm { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 14px; }
  .confirm button { padding: 3px 9px; }
  /* aria-disabled keeps the focus on a button that is at the edge; a click there only says so. */
  /* Dimmed only while the row shows its buttons: on its own this rule outweighs `.row .remove` and kept the arrow visible. */
  button.icon[aria-disabled='true'] { cursor: default; }
  .row:is(:hover, :focus-within) button.icon[aria-disabled='true'] { opacity: 0.35; }
  button.icon[aria-disabled='true']:hover { color: var(--muted); }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-left: auto; font-size: 14px; }
  .tools button { padding: 3px 9px; }
  .tools .danger { color: var(--danger); }
  .pick { flex: none; width: 16px; height: 16px; margin: 0; padding: 0; accent-color: var(--accent-solid); cursor: pointer; }
  /* The box column opens from nothing, pushing the tab to the right; the row's 10px gap opens with it. */
  .pickcol {
    flex: none; display: inline-flex; width: 0; margin-right: -10px; opacity: 0;
    overflow: clip; overflow-clip-margin: 4px;
    transition: width 0.18s ease, margin-right 0.18s ease, opacity 0.18s ease;
  }
  .row.selecting .pickcol { width: 16px; margin-right: 0; opacity: 1; }
  /* The hidden arrows give back the 26px the box column takes, in step with it: the title keeps its width and is
     cut at the same place in both modes. */
  .row .remove[data-act='up'] { transition: margin-left 0.18s ease; }
  .row .remove.held { visibility: hidden; }
  .row .remove.held[data-act='up'] { margin-left: -26px; }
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
    overflow-wrap: anywhere; font-size: 14px; margin-top: 2px;
  }
  .clip-quote { padding-left: 8px; border-left: 3px solid var(--accent); color: var(--secondary); font-style: italic; }
  .clip-note { color: var(--text); }
  .row.grab { cursor: grab; }
  .flip { display: inline-flex; transform: rotate(180deg); }
  .link { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .peek {
    display: flex; align-items: center; gap: 6px; width: calc(100% - 42px); margin: 2px 8px 4px 42px;
    border: 0; padding: 2px 4px; text-align: left; color: var(--muted); font-size: 13px;
  }
  .peek:hover { color: var(--text); background: var(--hover); }
  .chip { flex: none; border: 1px solid var(--border-strong); border-radius: 10px; padding: 0 7px; font-size: 12px; }
  .preview { min-width: 0; color: var(--secondary); }
  .quote, .note, .editor { margin: 0 8px 8px 42px; }
  .draft-outside { display: grid; gap: 6px; margin: 8px 8px 8px 42px; }
  .mover { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 8px 8px 42px; font-size: 14px; }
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
