<script lang="ts">
  import { t } from '@/lib/t';
  import { announce } from '@/lib/announce.svelte';
  import { logError } from '@/lib/error-log';
  import { openOrSwitch } from '@/lib/open-page';
  import { onKeydown, stepItem } from '@/lib/reorder';
  import { describeSaveError, moveBefore, newId, removeMany, restoreRemoved, type Removed, type Site } from '@/lib/shelf';
  import { onDragFinished } from '@/lib/drag';
  import { findDuplicate } from '@/lib/site-list';
  import { sitesItem, updateItem } from '@/lib/shelf-storage';
  import { notifyFailure, offerUndo, saveOrNotify } from '@/lib/undo.svelte';
  import { stored } from '@/lib/stored.svelte';
  import Favicon from '@/lib/ui/Favicon.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import SiteDialog from './SiteDialog.svelte';
  import Suggestions from './Suggestions.svelte';

  const sites = stored(sitesItem, []);

  let editing = $state<Site | 'new' | null>(null);
  // Dragged and target tiles are kept by id: the list may change in another window during a drag.
  let dragFrom = $state<string | null>(null);
  let dropAt = $state<string | null>(null);

  /** Resolves to a message when the site could not be saved (the dialog then stays open). */
  async function save(site: Site): Promise<string | undefined> {
    let duplicate = false;
    try {
      await updateItem(sitesItem, (list) => {
        // checked here, on the list as it is stored now, so two windows cannot both add the same address
        duplicate = findDuplicate(list, site.id, site.url) !== undefined;
        if (duplicate) return list;
        return list.some((s) => s.id === site.id) ? list.map((s) => (s.id === site.id ? site : s)) : [...list, site];
      });
    } catch (error) {
      void logError('newtab', error);
      return describeSaveError(error);
    }
    if (duplicate) return t('sites.duplicate');
    editing = null;
  }

  async function remove(id: string) {
    editing = null;
    let removed: Removed<Site>[] = [];
    try {
      await updateItem(sitesItem, (list) => {
        const result = removeMany(list, [id]);
        removed = result.removed;
        return result.list;
      });
    } catch (error) {
      void logError('newtab', error);
      notifyFailure(describeSaveError(error));
      return;
    }
    if (removed.length === 0) return;
    offerUndo(t('undo.removed'), () => updateItem(sitesItem, (list) => restoreRemoved(list, removed, (current, item) => !!findDuplicate(current, item.id, item.url))));
  }

  $effect(() => {
    if (dragFrom !== null) return onDragFinished(() => (dragFrom = dropAt = null));
  });

  function drop(event: DragEvent, id: string) {
    event.preventDefault();
    const from = dragFrom; // the update runs later, after the drag state below is reset
    dragFrom = dropAt = null;
    if (from !== null) void saveOrNotify(() => updateItem(sitesItem, (list) => moveBefore(list, from, id)));
  }

  /** The control to focus once the list is drawn again: moving a focused tile drops the focus. */
  let refocus: HTMLElement | null = null;
  $effect(() => {
    void sites.value;
    const node = refocus;
    refocus = null;
    if (node?.isConnected) node.focus();
  });

  /** Moves a site one place left (-1) or right (+1), from the keyboard or the buttons, and says where it is. */
  function step(id: string, delta: -1 | 1, from: HTMLElement) {
    const list = sites.value;
    const index = list.findIndex((site) => site.id === id);
    if (index === -1) return;
    const title = list[index]!.title || list[index]!.url;
    if (stepItem(list, id, delta) === list) {
      announce(delta < 0 ? t('reorder.atStart', title) : t('reorder.atEnd', title));
      return;
    }
    refocus = from;
    // Said only once the move is written; a failure is reported next to the undo offers.
    void saveOrNotify(() => updateItem(sitesItem, (current) => stepItem(current, id, delta))).then((saved) => {
      if (saved) announce(t('reorder.moved', title, index + delta + 1, list.length));
      else if (refocus === from) refocus = null;
    });
  }

  function moveKey(event: KeyboardEvent, id: string) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    step(id, delta, event.target as HTMLElement);
  }
</script>

<section aria-labelledby="sites-title">
  <h2 id="sites-title"><Icon name="pin" size={15} />{t('sites.title')}</h2>

  <div class="grid" role="list">
    {#each sites.value as site (site.id)}
      <div
        class="tile"
        class:over={dropAt === site.id && dragFrom !== site.id}
        class:dragging={dragFrom === site.id}
        role="listitem"
        draggable="true"
        ondragstart={(e) => {
          dragFrom = site.id;
          e.dataTransfer!.effectAllowed = 'move';
          e.dataTransfer!.setData('text/plain', site.id);
        }}
        ondragover={(e) => {
          if (dragFrom === null) return;
          e.preventDefault();
          dropAt = site.id;
        }}
        ondrop={(e) => drop(e, site.id)}
        ondragleave={(e) => {
          if (dropAt === site.id && !e.currentTarget.contains(e.relatedTarget as Node | null)) dropAt = null;
        }}
        ondragend={() => (dragFrom = dropAt = null)}
        use:onKeydown={(e) => moveKey(e, site.id)}
      >
        <a href={site.url} draggable="false" title={site.url} onclick={(e) => openOrSwitch(e, site.url)}>
          <Favicon url={site.url} title={site.title} size={36} />
          <span class="ellipsis">{site.title}</span>
        </a>
        <div class="moves">
          <button class="icon move" aria-label={t('reorder.left')} title={t('reorder.left')} onclick={(e) => step(site.id, -1, e.currentTarget)}>
            <span class="flip"><Icon name="chevron-right" size={12} /></span>
          </button>
          <button class="icon move" aria-label={t('reorder.right')} title={t('reorder.right')} onclick={(e) => step(site.id, 1, e.currentTarget)}>
            <Icon name="chevron-right" size={12} />
          </button>
        </div>
        <button class="icon edit" aria-label={t('sites.edit', site.title)} onclick={() => (editing = site)}>
          <Icon name="pencil" size={13} />
        </button>
      </div>
    {/each}

    <!-- a list may only hold list items; the cell is a grid so the button still fills it -->
    <div class="cell" role="listitem">
      <button class="tile add" onclick={() => (editing = 'new')}>
        <span class="plus"><Icon name="plus" size={16} /></span>
        <span>{t('common.add')}</span>
      </button>
    </div>
  </div>

  {#if sites.ready}
    <Suggestions sites={sites.value} />
  {/if}

  {#if sites.ready && sites.value.length === 0}
    <p class="empty">{t('sites.empty')}</p>
  {/if}
</section>

{#if editing}
  <SiteDialog
    site={editing === 'new' ? { id: newId(), title: '', url: '' } : editing}
    isNew={editing === 'new'}
    existing={sites.value}
    onsave={save}
    ondelete={remove}
    oncancel={() => (editing = null)}
  />
{/if}

<style>
  .cell { display: grid; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 4px; }
  .tile { position: relative; border-radius: 12px; }
  .tile a, .tile.add {
    display: flex; flex-direction: column; align-items: center; gap: 6px;
    padding: 12px 6px 10px; border-radius: 12px; width: 100%;
  }
  .tile a span:last-child { max-width: 100%; font-size: 13px; font-weight: 600; }
  .tile:hover { background: var(--card); }
  .tile.dragging { opacity: 0.4; }
  .tile.over { box-shadow: inset 0 0 0 2px var(--accent); }
  /* Icon sits 12px from the tile top and 36px tall, so its centre is at y=30 and its bottom edge at y=48.
     The pencil takes the top-right corner (y 0-24); the arrows take the lower band (y 24-48) at the
     left and right edges, so none of the three boxes overlaps the favicon (x 34-70 in a 104px tile). */
  .edit {
    position: absolute; top: 0; right: 2px; width: 24px; height: 24px; padding: 0;
    align-items: center; justify-content: center; opacity: 0;
  }
  .tile:hover .edit, .edit:focus-visible { opacity: 1; }
  .moves {
    position: absolute; top: 24px; left: 2px; right: 2px; display: flex; justify-content: space-between;
    opacity: 0; pointer-events: none;
  }
  .moves .move {
    width: 24px; height: 24px; padding: 0; align-items: center; justify-content: center;
    pointer-events: auto;
  }
  /* :focus-visible, not :focus-within: a mouse click focuses the arrow but must not leave it shown */
  .tile:hover .moves, .tile:has(:focus-visible) .moves { opacity: 1; }
  .flip { display: inline-flex; transform: rotate(180deg); }
  .add { border: 0; color: var(--muted); font-size: 13px; }
  .add:hover { background: var(--card); color: var(--text); }
  .plus {
    width: 36px; height: 36px; display: flex; align-items: center; justify-content: center;
    border: 1px dashed var(--border-strong); border-radius: 8px;
  }
</style>
