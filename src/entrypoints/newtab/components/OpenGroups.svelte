<script lang="ts">
  import { t } from '@/lib/t';
  import { command } from '@/lib/api';
  import { countByGroup } from '@/lib/open-tabs';
  import { colorOf, tabsCount } from '@/lib/shelf';

  interface OpenGroup {
    id: number;
    title: string;
    color: string;
    tabs: number;
  }

  let {
    onerror,
    oncount,
  }: { onerror: (message: string) => void; oncount?: (count: number) => void } = $props();

  let groups = $state<OpenGroup[]>([]);
  /** Counts the refreshes: an answer that comes after a newer one was asked for is dropped. */
  let generation = 0;
  let windowId: number | undefined;

  async function refresh() {
    const mine = ++generation;
    try {
      windowId ??= (await chrome.windows.getCurrent()).id;
      if (windowId === undefined) return;
      // One query for the tabs of the window; the groups' sizes are counted from it.
      const [found, tabs] = await Promise.all([chrome.tabGroups.query({ windowId }), chrome.tabs.query({ windowId })]);
      if (mine !== generation) return;
      const counts = countByGroup(tabs);
      groups = found.map((g) => ({ id: g.id, title: g.title ?? '', color: g.color, tabs: counts.get(g.id) ?? 0 }));
      oncount?.(found.length);
    } catch {
      // the window or the API is gone (or refused): the list keeps what it had
    }
  }

  $effect(() => {
    // Firefox has no tab groups: nothing to list, and nothing to listen to.
    if (!chrome.tabGroups) return;
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 150);
    };
    soon();
    /** Events of other windows do not change this window's groups. */
    const here = (id: number | undefined) => windowId === undefined || id === undefined || id === windowId;
    const listeners: Array<[chrome.events.Event<(...args: any[]) => void>, (...args: any[]) => void]> = [
      [chrome.tabGroups.onCreated, (g: chrome.tabGroups.TabGroup) => here(g.windowId) && soon()],
      [chrome.tabGroups.onUpdated, (g: chrome.tabGroups.TabGroup) => here(g.windowId) && soon()],
      [chrome.tabGroups.onRemoved, (g: chrome.tabGroups.TabGroup) => here(g.windowId) && soon()],
      [chrome.tabs.onCreated, (tab: chrome.tabs.Tab) => here(tab.windowId) && soon()],
      [chrome.tabs.onRemoved, (_id: number, info: { windowId: number }) => here(info?.windowId) && soon()],
      // only a change of the group matters here: titles and loading states of tabs change all the time
      [chrome.tabs.onUpdated, (_id: number, change: { groupId?: number }, tab: chrome.tabs.Tab) => change.groupId !== undefined && here(tab.windowId) && soon()],
      [chrome.tabs.onAttached, (_id: number, info: { newWindowId: number }) => here(info?.newWindowId) && soon()],
      [chrome.tabs.onDetached, (_id: number, info: { oldWindowId: number }) => here(info?.oldWindowId) && soon()],
    ];
    for (const [event, listener] of listeners) event.addListener(listener);
    return () => {
      clearTimeout(timer);
      generation += 1; // an answer still on its way is for a page that is gone
      for (const [event, listener] of listeners) event.removeListener(listener);
    };
  });

  async function stash(id: number) {
    try {
      const result = await command({ type: 'stash-group', groupId: id });
      if (!result.ok) onerror(result.error || t('err.generic'));
    } catch {
      onerror(t('err.generic'));
    }
  }
</script>

{#each groups as group (group.id)}
  <div class="card open">
    <span class="dot" style="background:{colorOf(group.color)}" aria-hidden="true"></span>
    <span class="grow ellipsis">
      {t('shelf.openNow')} <strong>{group.title || t('common.untitled')}</strong>
      <span class="muted">· {tabsCount(group.tabs)}</span>
    </span>
    <button onclick={() => stash(group.id)}>{t('shelf.stashGroup')}</button>
  </div>
{/each}

<style>
  .open { display: flex; align-items: center; gap: 8px; padding: 8px 10px; margin-bottom: 8px; border-style: dashed; }
  .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .grow { flex: 1; min-width: 0; }
  strong { font-weight: 700; }
</style>
