<script lang="ts">
  import { t } from '@/lib/t';
  import { logError } from '@/lib/error-log';
  import { describeSaveError, moveItem, newId, pickTabOnPage, removeById, type Site } from '@/lib/shelf';
  import { sitesItem, updateItem } from '@/lib/shelf-storage';
  import { stored } from '@/lib/stored.svelte';
  import Favicon from '@/lib/ui/Favicon.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import SiteDialog from './SiteDialog.svelte';
  import Suggestions from './Suggestions.svelte';

  const sites = stored(sitesItem, []);

  let editing = $state<Site | 'new' | null>(null);
  let dragFrom = $state<number | null>(null);
  let dropAt = $state<number | null>(null);

  /** Resolves to a message when the site could not be saved (the dialog then stays open). */
  async function save(site: Site): Promise<string | undefined> {
    try {
      await updateItem(sitesItem, (list) =>
        list.some((s) => s.id === site.id) ? list.map((s) => (s.id === site.id ? site : s)) : [...list, site],
      );
    } catch (error) {
      void logError('newtab', error);
      return describeSaveError(error);
    }
    editing = null;
  }

  function remove(id: string) {
    void updateItem(sitesItem, (list) => removeById(list, id));
    editing = null;
  }

  /**
   * A plain click goes to the tab that already shows this very page (and this new tab page,
   * having done its job, closes); another page of the same site, say a YouTube video when the
   * tile is the YouTube home page, does not count. Modified clicks keep the usual link behaviour.
   */
  async function openSite(event: MouseEvent, site: Site) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const [current, open] = await Promise.all([chrome.tabs.getCurrent(), chrome.tabs.query({})]);
    const match = pickTabOnPage(open, site.url, current?.id);
    if (match?.id === undefined) {
      location.href = site.url;
      return;
    }
    await chrome.tabs.update(match.id, { active: true });
    await chrome.windows.update(match.windowId, { focused: true });
    if (current?.id !== undefined) await chrome.tabs.remove(current.id);
  }

  function drop(event: DragEvent, index: number) {
    event.preventDefault();
    const from = dragFrom; // the update runs later, after the drag state below is reset
    dragFrom = dropAt = null;
    if (from !== null) void updateItem(sitesItem, (list) => moveItem(list, from, index));
  }
</script>

<section aria-labelledby="sites-title">
  <h2 id="sites-title"><Icon name="pin" size={15} />{t('sites.title')}</h2>

  <div class="grid">
    {#each sites.value as site, index (site.id)}
      <div
        class="tile"
        class:over={dropAt === index && dragFrom !== index}
        class:dragging={dragFrom === index}
        role="listitem"
        draggable="true"
        ondragstart={(e) => {
          dragFrom = index;
          e.dataTransfer!.effectAllowed = 'move';
          e.dataTransfer!.setData('text/plain', site.id);
        }}
        ondragover={(e) => {
          if (dragFrom === null) return;
          e.preventDefault();
          dropAt = index;
        }}
        ondrop={(e) => drop(e, index)}
        ondragend={() => (dragFrom = dropAt = null)}
      >
        <a href={site.url} draggable="false" title={site.url} onclick={(e) => openSite(e, site)}>
          <Favicon url={site.url} title={site.title} size={36} />
          <span class="ellipsis">{site.title}</span>
        </a>
        <button class="icon edit" aria-label={t('sites.edit', site.title)} onclick={() => (editing = site)}>
          <Icon name="pencil" size={13} />
        </button>
      </div>
    {/each}

    <button class="tile add" onclick={() => (editing = 'new')}>
      <span class="plus"><Icon name="plus" size={16} /></span>
      <span>{t('common.add')}</span>
    </button>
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
  .edit { position: absolute; top: 4px; right: 4px; opacity: 0; }
  .tile:hover .edit, .edit:focus-visible { opacity: 1; }
  .add { border: 0; color: var(--muted); font-size: 12px; }
  .add:hover { background: var(--card); color: var(--text); }
  .plus {
    width: 36px; height: 36px; display: flex; align-items: center; justify-content: center;
    border: 1px dashed var(--border-strong); border-radius: 8px;
  }
</style>
