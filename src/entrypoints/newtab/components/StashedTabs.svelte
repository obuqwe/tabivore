<script lang="ts">
  import { t } from '@/lib/t';
  import { announce } from '@/lib/announce.svelte';
  import { openOrSwitch } from '@/lib/open-page';
  import { logError } from '@/lib/error-log';
  import { onKeydown, stepItem } from '@/lib/reorder';
  import {
    addNote,
    clip,
    describeSaveError,
    domainOf,
    editStashedTab,
    formatFullDate,
    formatSavedAt,
    groupsWithPage,
    moveBefore,
    NOTE_MAX,
    removeAnnotation,
    removeById,
    setAnnotationNote,
    tabMatches,
    urlTaken,
    type StashedGroupTab,
    type StashedTab,
  } from '@/lib/shelf';
  import { submitKeyLabel } from '@/lib/platform';
  import { stashedGroupsItem, stashedTabsItem, updateItem } from '@/lib/shelf-storage';
  import { askDelete } from '@/lib/confirm.svelte';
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

  const shown = $derived(tabs.value.filter((tab) => tabMatches(tab, query)));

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
  const reorderable = $derived(query.trim() === '');

  function drop(event: DragEvent, id: string) {
    event.preventDefault();
    const from = dragFrom; // the update runs later, after the drag state below is reset
    dragFrom = dropAt = null;
    if (from !== null && from !== id) void updateItem(stashedTabsItem, (list) => moveBefore(list, from, id));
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
    const list = tabs.value;
    const index = list.findIndex((tab) => tab.id === id);
    if (index === -1) return;
    const title = list[index]!.title || list[index]!.url;
    if (stepItem(list, id, delta) === list) {
      announce(delta < 0 ? t('reorder.atStart', title) : t('reorder.atEnd', title));
      return;
    }
    refocus = from;
    void updateItem(stashedTabsItem, (current) => stepItem(current, id, delta));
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

  const remove = (id: string) =>
    void askDelete(t('confirm.deleteTab'), () => void updateItem(stashedTabsItem, (list) => removeById(list, id)));

  const change = (id: string, fn: (tab: StashedTab) => StashedTab) =>
    updateItem(stashedTabsItem, (list) => list.map((tab) => (tab.id === id ? fn(tab) : tab)));

  function edit(id: string, at: number | 'new', note: string | undefined) {
    editing = { id, at };
    draft = note ?? '';
    error = '';
    if (!opened.includes(id)) opened = [...opened, id];
  }

  async function saveNote() {
    if (!editing) return;
    const { id, at } = editing;
    try {
      await change(id, (tab) => (at === 'new' ? addNote(tab, draft) : setAnnotationNote(tab, at, draft)));
      editing = null;
    } catch (e) {
      void logError('newtab', e);
      error = describeSaveError(e);
    }
  }

  const dropAnnotation = (id: string, at: number) =>
    void askDelete(t('confirm.deleteNote'), () => {
      editing = null;
      void change(id, (tab) => removeAnnotation(tab, at));
    });

  const isEditing = (id: string, at: number | 'new') => editing?.id === id && editing.at === at;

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
  <div class="muted label">{t('stashed.title')}</div>
  <div role="list">
    {#each shown as tab (tab.id)}
      <div
        class="item"
        role="listitem"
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
          }}
        >
          <a class="grow link" href={tab.url} draggable="false" onclick={(e) => openOrSwitch(e, tab.url)}>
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
            <button class="icon remove" aria-label={t('reorder.up')} title={t('reorder.up')} onclick={(e) => step(tab.id, -1, e.currentTarget)}>
              <span class="flip"><Icon name="chevron-down" size={13} /></span>
            </button>
            <button class="icon remove" aria-label={t('reorder.down')} title={t('reorder.down')} onclick={(e) => step(tab.id, 1, e.currentTarget)}>
              <Icon name="chevron-down" size={13} />
            </button>
          {/if}
          <button class="icon remove" aria-label={t('link.edit')} title={t('link.edit')} onclick={() => (linkEditing = tab.id)}>
            <Icon name="link" size={13} />
          </button>
          <button class="icon remove" aria-label={t('stashed.addNote')} title={t('stashed.addNote')} onclick={() => edit(tab.id, 'new', undefined)}>
            <Icon name="pencil" size={13} />
          </button>
          <button class="icon remove" aria-label={t('stashed.remove')} onclick={() => remove(tab.id)}>
            <Icon name="x" size={14} />
          </button>
        </div>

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
            <div class="ann">
              {#if annotation.quote}
                <blockquote class="quote">{annotation.quote}</blockquote>
              {/if}
              {#if isEditing(tab.id, at)}
                {@render editor()}
              {:else if annotation.note}
                <p class="note">{annotation.note}</p>
              {/if}
              <div class="annact">
                <button class="icon" aria-label={annotation.note ? t('stashed.editNote') : t('stashed.addNote')} onclick={() => edit(tab.id, at, annotation.note)}>
                  <Icon name="pencil" size={12} />
                </button>
                <button class="icon" aria-label={t('stashed.removeAnnotation')} title={t('stashed.removeAnnotation')} onclick={() => dropAnnotation(tab.id, at)}>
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
  .label { margin: 4px 0 4px 8px; }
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
