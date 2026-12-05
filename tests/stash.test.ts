import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StashedTab } from '../src/lib/shelf';

const state = vi.hoisted(() => ({ list: [] as unknown[], closeAfterStash: false, autoArchive: true }));

vi.mock('../src/lib/shelf-storage', () => ({
  stashedTabsItem: { getValue: async () => state.list },
  stashedGroupsItem: {},
  liveGroupsItem: {},
  updateItem: async (_item: unknown, fn: (list: unknown[]) => unknown[]) => {
    state.list = await fn(state.list);
  },
}));
vi.mock('../src/lib/storage', () => ({
  loadSettings: async () => ({ closeAfterStash: state.closeAfterStash, autoArchive: state.autoArchive, autoArchiveAfterHours: 1 }),
}));
vi.mock('../src/lib/locale-prefs', () => ({ ensureLocale: async () => {} }));
vi.mock('../src/lib/action', () => ({ syncActionTitle: async () => {} }));
vi.mock('../src/lib/error-log', () => ({ logError: async () => {} }));
// The icon cache is Firefox-only and needs the extension's storage; stashing must not wait for it.
vi.mock('../src/lib/site-icons', () => ({ rememberTabIcons: async () => {} }));
vi.mock('../src/lib/motion', () => ({ closeDelayAfterStash: () => 0 }));

import { ARCHIVE_ALARM, BADGE_ALARM, archiveIdleTabs, failureNotice, stashGroup, stashLink, stashTab, syncArchiveAlarm } from '../src/lib/stash';
import { t } from '../src/lib/t';

const remove = vi.fn(async () => {});
const sendMessage = vi.fn(async () => {});
const url = 'https://app.example.com/orders/42/items?tab=2#/details/7?x=1';

beforeEach(() => {
  state.list = [];
  state.closeAfterStash = false;
  state.autoArchive = true;
  remove.mockClear();
  sendMessage.mockClear();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    alarms: { get: vi.fn(async () => undefined), create: vi.fn(async () => {}), clear: vi.fn(async () => true) },
    action: { setBadgeBackgroundColor: vi.fn(), setBadgeText: vi.fn(), setTitle: vi.fn() },
    tabs: {
      get: async () => ({ id: 5, windowId: 1, url, title: 'Order 42' }),
      query: async () => [{ id: 5 }, { id: 6 }],
      sendMessage,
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

  it('leaves a tab whose page has a draft or a half-filled form', async () => {
    chromeMock().tabs.query = async () => [{ ...idle, id: 7 }, { ...idle, id: 8 }, { id: 9, windowId: 1 }];
    sendMessage.mockImplementation((async (tabId: number) => tabId === 7) as never);
    expect(await archiveIdleTabs(now)).toBe(1);
    expect(remove).toHaveBeenCalledWith([8]);
    sendMessage.mockImplementation(async () => {});
  });

  it('does not count the time the browser was closed', async () => {
    const session: Record<string, unknown> = { browserStartedAt: now - 3_600_000 / 2 };
    (chromeMock() as unknown as { storage: unknown }).storage = {
      session: { get: async (key: string) => ({ [key]: session[key] }), set: async (v: Record<string, unknown>) => Object.assign(session, v) },
    };
    chromeMock().tabs.query = async () => [{ ...idle, id: 8 }, { id: 9, windowId: 1 }];
    expect(await archiveIdleTabs(now)).toBe(0);
    expect(remove).not.toHaveBeenCalled();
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
    // 7 stays open, so it is not counted as archived.
    expect(await archiveIdleTabs(now)).toBe(1);
    expect(remove).toHaveBeenCalledWith(8);
    remove.mockImplementation(async () => {});
  });

  it('rolls back a tab that became active during the retry after a failed bulk close', async () => {
    const other = 'https://other.example/';
    let failed = false;
    chromeMock().tabs.query = async () => [
      { ...idle, id: 7, active: failed },
      { ...idle, id: 8, url: other },
      { id: 9, windowId: 1 },
    ];
    remove.mockImplementation((async (ids: unknown) => {
      if (Array.isArray(ids)) {
        failed = true;
        throw new Error('Tabs cannot be edited right now');
      }
    }) as () => Promise<void>);
    expect(await archiveIdleTabs(now)).toBe(1);
    expect(remove).toHaveBeenCalledWith(8);
    expect(remove).not.toHaveBeenCalledWith(7);
    expect((state.list as StashedTab[]).map((tab) => tab.url)).toEqual([other]);
    remove.mockImplementation(async () => {});
  });

  it('rolls back a tab whose single close fails after a failed bulk close', async () => {
    const other = 'https://other.example/';
    chromeMock().tabs.query = async () => [{ ...idle, id: 7 }, { ...idle, id: 8, url: other }, { id: 9, windowId: 1 }];
    remove.mockImplementation((async (ids: unknown) => {
      if (Array.isArray(ids) || ids === 7) throw new Error('Tabs cannot be edited right now');
    }) as () => Promise<void>);
    expect(await archiveIdleTabs(now)).toBe(1);
    expect((state.list as StashedTab[]).map((tab) => tab.url)).toEqual([other]);
    remove.mockImplementation(async () => {});
  });

  it('a window that closes before its replacement tab opens does not stop the other windows', async () => {
    const other = 'https://other.example/';
    const tabs = [
      { ...idle, id: 7, windowId: 1 },
      { ...idle, id: 8, windowId: 2, url: other },
      { id: 10, windowId: 2, active: true },
    ];
    chromeMock().tabs.query = async (query: { windowId?: number }) =>
      tabs.filter((tab) => query.windowId === undefined || tab.windowId === query.windowId);
    chromeMock().tabs.create = vi.fn(async () => {
      throw new Error('No window with id: 1.');
    });
    expect(await archiveIdleTabs(now)).toBe(1);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith([8]);
    expect((state.list as StashedTab[]).map((tab) => tab.url)).toEqual([other]);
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

describe('failureNotice', () => {
  it('says nothing when the stash worked', () => {
    expect(failureNotice({ ok: true })).toBeUndefined();
  });

  it('carries the reason of a failure to the page', () => {
    expect(failureNotice({ ok: false, error: 'why' })).toEqual({ type: 'stash-failed', text: 'why' });
  });

  it('falls back to a generic reason when there is none', () => {
    expect(failureNotice({ ok: false })).toEqual({ type: 'stash-failed', text: t('err.generic') });
  });
});

describe('stashTab page notice', () => {
  const chromeMock = () => (globalThis as unknown as { chrome: { tabs: Record<string, unknown> } }).chrome;

  it('tells the page of the tab why a stash failed', async () => {
    chromeMock().tabs.get = async () => ({ id: 5, windowId: 1, url: 'chrome://settings', title: 'x' });
    const result = await stashTab(5);
    expect(result.ok).toBe(false);
    expect(sendMessage).toHaveBeenCalledWith(5, { type: 'stash-failed', text: result.error }, { frameId: 0 });
  });

  it('tells the page of the active tab when no tab id is given', async () => {
    const c = chromeMock() as unknown as { tabs: Record<string, unknown> };
    c.tabs.query = async () => [{ id: 9, windowId: 1, url: 'chrome://newtab/', title: 'x' }];
    await stashTab();
    expect(sendMessage).toHaveBeenCalledWith(9, expect.objectContaining({ type: 'stash-failed' }), { frameId: 0 });
  });

  it('sends the success message only, never the failure one', async () => {
    expect((await stashTab(5)).ok).toBe(true);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(5, expect.objectContaining({ type: 'stashed' }), { frameId: 0 });
  });

  it('stays silent when the tab does not exist', async () => {
    chromeMock().tabs.get = async () => {
      throw new Error('No tab with id 5');
    };
    expect((await stashTab(5)).ok).toBe(false);
    expect(sendMessage).not.toHaveBeenCalled();
  });
});

it('leaves a tab activated during the unsaved-input IPC off the shelf', async () => {
  const now = Date.now();
  const tab = { id: 7, windowId: 1, url, lastAccessed: now - 7_200_000, groupId: -1, active: false };
  chrome.tabs.query = vi.fn(async () => [{ ...tab }]) as never;
  sendMessage.mockImplementationOnce(async () => { tab.active = true; });
  expect(await archiveIdleTabs(now)).toBe(0);
  expect(state.list).toEqual([]);
  expect(remove).not.toHaveBeenCalled();
});

it('reports a saved tab as successful when its window closes before the replacement tab opens', async () => {
  state.closeAfterStash = true;
  chrome.tabs.query = vi.fn(async () => [{ id: 5, windowId: 1 }]) as never;
  chrome.tabs.create = vi.fn(async () => {
    throw new Error('No window with id: 1.');
  }) as never;
  const result = await stashTab(5);
  expect(result).toEqual({ ok: true });
  expect(remove).not.toHaveBeenCalled();
  expect(state.list).toHaveLength(1);
});

it('reports a saved tab as successful when the tab refuses to close', async () => {
  remove.mockImplementation(async () => {
    throw new Error('Tabs cannot be edited right now (user may be dragging a tab).');
  });
  try {
    const result = await stashTab(5, {}, true);
    expect(result).toEqual({ ok: true });
    expect(remove).toHaveBeenCalledWith(5);
    expect(state.list).toHaveLength(1);
  } finally {
    remove.mockImplementation(async () => {});
  }
});

it('reports a saved tab as successful when its window is already gone', async () => {
  chrome.tabs.query = vi.fn(async () => []) as never;
  expect((await stashTab(5, {}, true)).ok).toBe(true);
  expect(remove).not.toHaveBeenCalled();
});

it('rolls back a stale archive when a tab becomes pinned during the storage write', async () => {
  const now = Date.now();
  const tab = { id: 8, windowId: 1, url, lastAccessed: now - 7_200_000, groupId: -1 };
  chrome.tabs.query = vi.fn(async (query: { windowId?: number }) => [{ ...tab, pinned: query.windowId !== undefined }]) as never;
  expect(await archiveIdleTabs(now)).toBe(0);
  expect(state.list).toEqual([]);
  expect(remove).not.toHaveBeenCalled();
});

it('opens a replacement before retrying survivors of a bulk archive', async () => {
  const now = Date.now();
  const tab = { id: 8, windowId: 1, url, groupId: -1, lastAccessed: now - 7_200_000 };
  let sole = false;
  const create = vi.fn(async () => { sole = false; });
  chrome.tabs.create = create as never;
  chrome.tabs.query = vi.fn(async () => sole ? [tab] : [tab, { id: 9, active: true }]) as never;
  remove.mockImplementationOnce(async () => { sole = true; throw new Error('bulk failed'); });
  expect(await archiveIdleTabs(now)).toBe(1);
  expect(create).toHaveBeenCalledWith({ active: true, windowId: 1 });
  expect(remove).toHaveBeenLastCalledWith(8);
});
