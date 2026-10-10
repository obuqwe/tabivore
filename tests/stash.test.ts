import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StashedTab } from '../src/lib/shelf';

const state = vi.hoisted(() => ({ list: [] as unknown[], closeAfterStash: false, autoArchive: true }));

vi.mock('../src/lib/shelf-storage', () => ({
  stashedTabsItem: { getValue: async () => state.list },
  stashedGroupsItem: {},
  liveGroupsItem: {},
  updateItem: async (_item: unknown, fn: (list: unknown[]) => unknown[]) => {
    state.list = fn(state.list);
  },
}));
vi.mock('../src/lib/storage', () => ({
  loadSettings: async () => ({ closeAfterStash: state.closeAfterStash, autoArchive: state.autoArchive, autoArchiveAfterHours: 1 }),
}));
vi.mock('../src/lib/locale-prefs', () => ({ ensureLocale: async () => {} }));
vi.mock('../src/lib/action', () => ({ syncActionTitle: async () => {} }));
vi.mock('../src/lib/error-log', () => ({ logError: async () => {} }));
vi.mock('../src/lib/motion', () => ({ closeDelayAfterStash: () => 0 }));

import { ARCHIVE_ALARM, BADGE_ALARM, archiveIdleTabs, stashGroup, stashLink, stashTab, syncArchiveAlarm } from '../src/lib/stash';

const remove = vi.fn(async () => {});
const url = 'https://app.example.com/orders/42/items?tab=2#/details/7?x=1';

beforeEach(() => {
  state.list = [];
  state.closeAfterStash = false;
  state.autoArchive = true;
  remove.mockClear();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    alarms: { get: vi.fn(async () => undefined), create: vi.fn(async () => {}), clear: vi.fn(async () => true) },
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

describe('stashTab details', () => {
  const chromeMock = () => (globalThis as unknown as { chrome: { tabs: Record<string, unknown> } }).chrome;

  it('uses the pending address of a tab that is still loading', async () => {
    chromeMock().tabs.get = async () => ({ id: 5, windowId: 1, url: '', pendingUrl: 'https://loading.example/', title: '' });
    expect((await stashTab(5)).ok).toBe(true);
    expect((state.list as StashedTab[])[0]?.url).toBe('https://loading.example/');
  });

  it('says on the icon that a quote was kept without its note', async () => {
    const setTitle = (globalThis as unknown as { chrome: { action: { setTitle: ReturnType<typeof vi.fn> } } }).chrome.action.setTitle;
    expect((await stashTab(5, { quote: 'q', noteUnavailable: true })).ok).toBe(true);
    expect(setTitle).toHaveBeenCalledWith({ title: expect.stringContaining('Tabivore:') });
  });

  it('wakes the worker with an alarm to clear a long-lived error badge', async () => {
    const c = (globalThis as unknown as { chrome: { alarms: { create: ReturnType<typeof vi.fn> } } }).chrome;
    await stashTab(5, {}, undefined).then(() => stashLink('chrome://settings'));
    expect(c.alarms.create).toHaveBeenCalledWith(BADGE_ALARM, expect.anything());
  });
});

describe('auto-archive', () => {
  const chromeMock = () => (globalThis as unknown as { chrome: { tabs: Record<string, unknown>; alarms: Record<string, ReturnType<typeof vi.fn>> } }).chrome;
  const now = Date.now();
  const idle = { windowId: 1, active: false, pinned: false, audible: false, groupId: -1, url, lastAccessed: now - 2 * 3_600_000 };

  it('leaves tabs the browser marks as not discardable', async () => {
    chromeMock().tabs.query = async () => [
      { ...idle, id: 7, autoDiscardable: false },
      { ...idle, id: 8 },
      { id: 9, windowId: 1 },
    ];
    expect(await archiveIdleTabs(now)).toBe(1);
    expect(remove).toHaveBeenCalledWith([8]);
  });

  it('skips a tab that was visited, or closed, between the first look and the write', async () => {
    let call = 0;
    chromeMock().tabs.query = async () => {
      call += 1;
      const list = [{ ...idle, id: 7 }, { ...idle, id: 8 }, { ...idle, id: 10 }, { id: 9, windowId: 1 }];
      if (call < 2) return list;
      // second look: 7 got used, 8 is gone
      return [{ ...idle, id: 7, lastAccessed: now - 1000 }, { ...idle, id: 10 }, { id: 9, windowId: 1 }];
    };
    expect(await archiveIdleTabs(now)).toBe(1);
    expect((state.list as StashedTab[]).map((t) => t.url)).toHaveLength(1);
    expect(remove).toHaveBeenCalledWith([10]);
  });

  it('a tab that was activated meanwhile is not archived', async () => {
    let call = 0;
    chromeMock().tabs.query = async () => {
      call += 1;
      return [{ ...idle, id: 7, active: call > 1 }, { id: 9, windowId: 1 }];
    };
    expect(await archiveIdleTabs(now)).toBe(0);
    expect(state.list).toEqual([]);
    expect(remove).not.toHaveBeenCalled();
  });

  it('does nothing when the setting is off', async () => {
    state.autoArchive = false;
    chromeMock().tabs.query = async () => [{ ...idle, id: 7 }, { id: 9, windowId: 1 }];
    expect(await archiveIdleTabs(now)).toBe(0);
    expect(remove).not.toHaveBeenCalled();
  });

  it('one tab that cannot be closed does not keep the others open', async () => {
    chromeMock().tabs.query = async () => [{ ...idle, id: 7 }, { ...idle, id: 8 }, { id: 9, windowId: 1 }];
    remove.mockImplementation((async (ids: unknown) => {
      if (Array.isArray(ids)) throw new Error('No tab with id: 7');
      if (ids === 7) throw new Error('No tab with id: 7');
    }) as () => Promise<void>);
    expect(await archiveIdleTabs(now)).toBe(2);
    expect(remove).toHaveBeenCalledWith(8);
    remove.mockImplementation(async () => {});
  });

  it('the alarm exists only while the setting is on', async () => {
    const alarms = chromeMock().alarms;
    await syncArchiveAlarm();
    expect(alarms.create).toHaveBeenCalledWith(ARCHIVE_ALARM, { periodInMinutes: 5 });

    state.autoArchive = false;
    alarms.get = vi.fn(async () => ({ name: ARCHIVE_ALARM }));
    await syncArchiveAlarm();
    expect(alarms.clear).toHaveBeenCalledWith(ARCHIVE_ALARM);
  });
});
