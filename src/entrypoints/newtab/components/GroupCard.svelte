<script lang="ts">
  import { t } from '@/lib/t';
  import { command } from '@/lib/api';
  import { colorOf, domainOf, formatFullDate, formatSavedAt, removeById, saveGroup, tabsCount, type StashedGroup } from '@/lib/shelf';
  import { stashedGroupsItem, updateItem } from '@/lib/shelf-storage';
  import Favicon from '@/lib/ui/Favicon.svelte';
  import Icon from '@/lib/ui/Icon.svelte';

  let { group, onerror }: { group: StashedGroup; onerror: (message: string) => void } = $props();

  const MAX_ICONS = 8;

  let expanded = $state(false);
  let renaming = $state(false);
  let name = $state('');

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

  const remove = () => void updateItem(stashedGroupsItem, (list) => removeById(list, group.id));

  const focusOnMount = (node: HTMLInputElement) => {
    node.focus();
    node.select();
  };
</script>

<!-- the title button is the keyboard control; this makes the whole card a bigger target for the mouse -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="card group" onclick={toggleFromCard}>
  <div class="stripe" style="background:{colorOf(group.color)}"></div>
  <div class="body">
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
        <button class="title" onclick={() => (expanded = !expanded)} aria-expanded={expanded}>
          <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={14} />
          <span class="ellipsis">{group.title || t('common.untitled')}</span>
        </button>
      {/if}
      <span class="muted" title={formatFullDate(group.savedAt)}>
        {tabsCount(group.tabs.length)} · {formatSavedAt(group.savedAt)}
      </span>
      <button class="icon" aria-label={t('group.rename')} onclick={startRename}><Icon name="pencil" size={13} /></button>
      <button class="icon" aria-label={t('group.delete')} onclick={remove}><Icon name="x" size={14} /></button>
      <button onclick={open}>{t('common.open')}</button>
    </div>

    {#if expanded}
      <div class="list">
        <!-- the same address can be in a group twice, so rows are not keyed by it -->
        {#each group.tabs as tab}
          <a class="row" href={tab.url}>
            <Favicon url={tab.url} title={tab.title} size={20} />
            <span class="grow">
              <span class="ellipsis block">{tab.title}</span>
              <span class="muted ellipsis block">{domainOf(tab.url)}</span>
            </span>
          </a>
        {/each}
      </div>
    {:else}
      <div class="icons">
        {#each group.tabs.slice(0, MAX_ICONS) as tab}
          <a href={tab.url} title={tab.title}><Favicon url={tab.url} title={tab.title} size={18} /></a>
        {/each}
        {#if hidden > 0}<span class="muted more">+{hidden}</span>{/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .group { display: flex; overflow: hidden; cursor: pointer; }
  .stripe { width: 6px; flex: none; }
  .body { flex: 1; min-width: 0; padding: 10px 12px; }
  .head { display: flex; align-items: center; gap: 6px; }
  .title { flex: 1; min-width: 0; display: flex; align-items: center; gap: 4px; border: 0; padding: 2px 4px; margin-left: -4px; font-size: 15px; font-weight: 700; text-align: left; }
  .rename { flex: 1; padding: 3px 6px; font-size: 14px; }
  .icons { display: flex; align-items: center; gap: 4px; margin-top: 8px; }
  .more { margin-left: 2px; }
  .list { margin-top: 6px; }
  .block { display: block; }
</style>
