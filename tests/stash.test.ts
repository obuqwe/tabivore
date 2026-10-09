import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StashedTab } from '../src/lib/shelf';

const state = vi.hoisted(() => ({ list: [] as unknown[], closeAfterStash: false }));

vi.mock('../src/lib/shelf-storage', () => ({
  stashedTabsItem: { getValue: async () => state.list },
  stashedGroupsItem: {},
  liveGroupsItem: {},
  updateItem: async (_item: unknown, fn: (list: unknown[]) => unknown[]) => {
    state.list = fn(state.list);
  },
}));
vi.mock('../src/lib/storage', () => ({
  loadSettings: async () => ({ closeAfterStash: state.closeAfterStash, autoArchive: true, autoArchiveAfterHours: 1 }),
}));
vi.mock('../src/lib/locale-prefs', () => ({ ensureLocale: async () => {} }));
vi.mock('../src/lib/action', () => ({ syncActionTitle: async () => {} }));
vi.mock('../src/lib/error-log', () => ({ logError: async () => {} }));
vi.mock('../src/lib/motion', () => ({ closeDelayAfterStash: () => 0 }));

import { archiveIdleTabs, stashGroup, stashLink, stashTab } from '../src/lib/stash';

const remove = vi.fn(async () => {});
const url = 'https://app.example.com/orders/42/items?tab=2#/details/7?x=1';

beforeEach(() => {
  state.list = [];
  state.closeAfterStash = false;
  remove.mockClear();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    action: { setBadgeBackgroundColor: vi.fn(), setBadgeText: vi.fn(), setTitle: vi.fn() },
    tabs: {
      get: async () => ({ id: 5, windowId: 1, url, title: 'Order 42' }),
      query: async () => [{ id: 5 }, { id: 6 }],
      sendMessage: async () => {},
      remove,
    },
  };
});

describe('stashTab', () => {
  it('keeps the #fragment and the dynamic route exactly as the tab shows them', async () => {
    expect((await stashTab(5)).ok).toBe(true);
    expect((state.list as StashedTab[])[0]?.url).toBe(url);
  });

  it('follows the "close after stashing" setting by default', async () => {
    await stashTab(5);
    expect(remove).not.toHaveBeenCalled();
    state.closeAfterStash = true;
    await stashTab(5);
    expect(remove).toHaveBeenCalledWith([5]);
  });

  it('closeTab overrides the setting for one stash, in both directions', async () => {
    state.closeAfterStash = true;
    await stashTab(5, {}, false);
    expect(remove).not.toHaveBeenCalled();
    state.closeAfterStash = false;
    await stashTab(5, {}, true);
    expect(remove).toHaveBeenCalledWith([5]);
  });
});

describe('private (incognito) tabs', () => {
  const chromeMock = () => (globalThis as unknown as { chrome: { tabs: Record<string, unknown>; tabGroups: unknown } }).chrome;

  it('stashTab refuses and keeps the tab open', async () => {
    state.closeAfterStash = true;
    chromeMock().tabs.get = async () => ({ id: 5, windowId: 1, url, title: 'x', incognito: true });
    const result = await stashTab(5);
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    expect(state.list).toEqual([]);
    expect(remove).not.toHaveBeenCalled();
  });

  it('stashLink refuses a link taken from a private tab', async () => {
    expect((await stashLink('https://example.com/', 'x', true)).ok).toBe(false);
    expect(state.list).toEqual([]);
    expect((await stashLink('https://example.com/', 'x')).ok).toBe(true);
  });

  it('stashGroup refuses a group with a private tab', async () => {
    const c = chromeMock();
    (c as unknown as { tabGroups: unknown }).tabGroups = { TAB_GROUP_ID_NONE: -1, get: async () => ({ id: 3, windowId: 1, color: 'blue' }) };
    c.tabs.query = async () => [{ id: 5, windowId: 1, url, incognito: true }];
    expect((await stashGroup(3, true)).ok).toBe(false);
    expect(remove).not.toHaveBeenCalled();
  });

  it('auto-archive skips private tabs', async () => {
    const now = Date.now();
    const idle = { windowId: 1, active: false, pinned: false, audible: false, groupId: -1, url, lastAccessed: now - 2 * 3_600_000 };
    chromeMock().tabs.query = async () => [
      { ...idle, id: 7, incognito: true },
      { ...idle, id: 8, incognito: false },
      { id: 9, windowId: 1 },
    ];
    expect(await archiveIdleTabs(now)).toBe(1);
    expect(remove).toHaveBeenCalledWith([8]);
  });
});
