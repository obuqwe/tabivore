<script lang="ts">
  import { t } from '@/lib/t';
  import { command } from '@/lib/api';
  import { colorOf, tabsCount } from '@/lib/shelf';

  interface OpenGroup {
    id: number;
    title: string;
    color: string;
    tabs: number;
  }

  let { onerror }: { onerror: (message: string) => void } = $props();

  let groups = $state<OpenGroup[]>([]);

  async function refresh() {
    const { id: windowId } = await chrome.windows.getCurrent();
    const found = await chrome.tabGroups.query({ windowId });
    groups = await Promise.all(
      found.map(async (g) => ({
        id: g.id,
        title: g.title ?? '',
        color: g.color,
        tabs: (await chrome.tabs.query({ groupId: g.id })).length,
      })),
    );
  }

  $effect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 150);
    };
    soon();
    const events = [
      chrome.tabGroups.onCreated,
      chrome.tabGroups.onUpdated,
      chrome.tabGroups.onRemoved,
      chrome.tabs.onCreated,
      chrome.tabs.onRemoved,
      chrome.tabs.onUpdated,
      chrome.tabs.onAttached,
      chrome.tabs.onDetached,
    ] as chrome.events.Event<() => void>[];
    for (const event of events) event.addListener(soon);
    return () => {
      clearTimeout(timer);
      for (const event of events) event.removeListener(soon);
    };
  });

  async function stash(id: number) {
    const result = await command({ type: 'stash-group', groupId: id });
    if (!result.ok) onerror(result.error ?? '');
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
