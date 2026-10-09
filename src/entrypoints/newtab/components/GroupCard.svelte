<script lang="ts">
  import { t } from '@/lib/t';
  import { command } from '@/lib/api';
  import { logError } from '@/lib/error-log';
  import { colorOf, describeSaveError, domainOf, editGroupTab, formatFullDate, formatSavedAt, highlightParts, removeById, saveGroup, tabsCount, visibleGroupTabs, type StashedGroup, type StashedGroupTab } from '@/lib/shelf';
  import { stashedGroupsItem, updateItem } from '@/lib/shelf-storage';
  import { askDelete } from '@/lib/confirm.svelte';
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

  const remove = () =>
    void askDelete(t('confirm.deleteGroup', group.title || t('common.untitled')), () =>
      void updateItem(stashedGroupsItem, (list) => removeById(list, group.id)),
    );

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
<div class="card group" role="presentation" onclick={toggleFromCard}>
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
          <button id={titleId} class="title" onclick={() => (expanded = !expanded)} aria-expanded={showList} aria-controls={panelId}>
            <Icon name={showList ? 'chevron-down' : 'chevron-right'} size={14} />
            <span class="ellipsis">{@render marked(group.title || t('common.untitled'))}</span>
          </button>
        </h3>
      {/if}
      <span class="muted" title={formatFullDate(group.savedAt)}>
        {tabsCount(group.tabs.length)} · {formatSavedAt(group.savedAt)}
      </span>
      <button class="icon" aria-label={t('group.rename')} onclick={startRename}><Icon name="pencil" size={13} /></button>
      <button class="icon" aria-label={t('group.delete')} onclick={remove}><Icon name="x" size={14} /></button>
      <button onclick={open}>{t('common.open')}</button>
    </div>

    {#if showList}
      <div class="list" id={panelId}>
        <!-- the same address can be in a group twice, so rows are not keyed by it -->
        {#each rows as { tab, index }}
          <div class="row" class:compact>
            <a class="grow link" href={tab.url}>
              <Favicon url={tab.url} title={tab.title} size={20} />
              <span class="grow">
                <span class="ellipsis block">{@render marked(tab.title)}</span>
                <span class="muted ellipsis block meta">{domainOf(tab.url)}</span>
              </span>
            </a>
            <button class="icon remove" aria-label={t('link.edit')} title={t('link.edit')} onclick={() => (linkEditing = index)}>
              <Icon name="link" size={13} />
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
  .stripe { width: 6px; flex: none; }
  .body { flex: 1; min-width: 0; padding: 10px 12px; }
  .head { display: flex; align-items: center; gap: 6px; }
  .heading { flex: 1; min-width: 0; display: flex; margin: 0; font-size: inherit; }
  .title { flex: 1; min-width: 0; display: flex; align-items: center; gap: 4px; border: 0; padding: 2px 4px; margin-left: -4px; font-size: 15px; font-weight: 700; text-align: left; }
  .rename { flex: 1; padding: 3px 6px; font-size: 14px; }
  .icons { display: flex; align-items: center; gap: 4px; margin-top: 8px; }
  /* a pointer target of at least 24x24 (WCAG 2.5.8) around the 18px icon */
  .icons a { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; min-height: 24px; }
  .more { margin-left: 2px; }
  .list { margin-top: 6px; }
  .row.compact { padding-block: 2px; }
  .row.compact .meta { display: none; }
  .block { display: block; }
  .link { display: flex; align-items: center; gap: 10px; min-width: 0; }
  mark { background: color-mix(in srgb, var(--accent) 25%, transparent); color: inherit; border-radius: 2px; }
</style>
