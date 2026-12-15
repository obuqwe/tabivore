import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StashedGroup } from '../src/lib/shelf';

const db = vi.hoisted(() => ({
  groups: [] as unknown[],
  live: {} as Record<string, number>,
  detached: [] as string[],
}));

vi.mock('../src/lib/shelf-storage', () => {
  const item = (key: 'groups' | 'live' | 'detached') => ({
    key,
    getValue: async () => db[key],
  });
  return {
    stashedTabsItem: { key: 'tabs', getValue: async () => [] },
    stashedGroupsItem: item('groups'),
    liveGroupsItem: item('live'),
    detachedGroupsItem: item('detached'),
    updateItem: async (it: { key: 'groups' | 'live' | 'tabs' | 'detached' }, fn: (v: unknown) => unknown) => {
      if (it.key === 'tabs') return;
      (db as Record<string, unknown>)[it.key] = fn(db[it.key]);
    },
  };
});
vi.mock('../src/lib/storage', () => ({ loadSettings: async () => ({ closeAfterStash: false, syncGroups: true }) }));
vi.mock('../src/lib/locale-prefs', () => ({ ensureLocale: async () => {} }));
vi.mock('../src/lib/action', () => ({ syncActionTitle: async () => {} }));
vi.mock('../src/lib/error-log', () => ({ logError: async () => {} }));
// The icon cache is Firefox-only and needs the extension's storage; stashing must not wait for it.
vi.mock('../src/lib/site-icons', () => ({ rememberTabIcons: async () => {} }));
vi.mock('../src/lib/motion', () => ({ closeDelayAfterStash: () => 0 }));

import { addToGroup, restoreGroup, stashGroup, syncLiveGroups } from '../src/lib/stash';

const saved: StashedGroup = {
  id: 'g1',
  title: 'Work',
  color: 'blue',
  savedAt: 1,
  tabs: [
    { url: 'https://a.example/', title: 'A' },
    { url: 'chrome://settings', title: 'S' },
    { url: 'https://b.example/', title: 'B' },
  ],
};

type Mock = ReturnType<typeof vi.fn>;
interface ChromeMock {
  windows: { getLastFocused: Mock; getAll: Mock; create: Mock; update: Mock };
  tabs: { create: Mock; get: Mock; remove: Mock; group: Mock; query: Mock; update: Mock };
  tabGroups: { update: Mock; get: Mock; query: Mock; TAB_GROUP_ID_NONE: number };
}
let c: ChromeMock;
let nextTab: number;

beforeEach(() => {
  db.groups = [saved];
  db.live = {};
  db.detached = [];
  nextTab = 100;
  c = {
    windows: {
      getLastFocused: vi.fn(async () => ({ id: 1, type: 'normal', incognito: false })),
      getAll: vi.fn(async () => []),
      create: vi.fn(async () => ({ id: 9, tabs: [{ id: 900 }] })),
      update: vi.fn(async () => ({})),
    },
    tabs: {
      create: vi.fn(async () => ({ id: nextTab++ })),
      get: vi.fn(async (id: number) => ({ id })),
      remove: vi.fn(async () => {}),
      group: vi.fn(async () => 55),
      query: vi.fn(async () => []),
      update: vi.fn(async () => ({})),
    },
    tabGroups: { update: vi.fn(async () => ({})), get: vi.fn(), query: vi.fn(async () => []), TAB_GROUP_ID_NONE: -1 },
  };
  (globalThis as unknown as { chrome: unknown }).chrome = {
    ...c,
    action: { setBadgeBackgroundColor: vi.fn(), setBadgeText: vi.fn(), setTitle: vi.fn() },
    alarms: { clear: vi.fn(async () => true), create: vi.fn(async () => {}) },
  };
});

describe('restoreGroup', () => {
  it('opens only addresses that can be stashed, groups them and remembers the live group', async () => {
    expect((await restoreGroup('g1')).ok).toBe(true);
    expect(c.tabs.create).toHaveBeenCalledTimes(2);
    expect(c.tabs.create.mock.calls.map(([o]) => o.url)).toEqual(['https://a.example/', 'https://b.example/']);
    expect(c.tabs.group).toHaveBeenCalledWith({ tabIds: [100, 101], createProperties: { windowId: 1 } });
    expect(c.tabGroups.update).toHaveBeenCalledWith(55, { title: 'Work', color: 'blue' });
    expect(db.live).toEqual({ g1: 55 });
  });

  it('does not open into a private window: takes another normal one', async () => {
    c.windows.getLastFocused.mockResolvedValue({ id: 2, type: 'normal', incognito: true });
    c.windows.getAll.mockResolvedValue([
      { id: 2, type: 'normal', incognito: true },
      { id: 3, type: 'normal', incognito: false, focused: false },
    ]);
    expect((await restoreGroup('g1')).ok).toBe(true);
    expect(c.tabs.create.mock.calls.every(([o]) => o.windowId === 3)).toBe(true);
  });

  it('opens a new window when there is no ordinary one', async () => {
    c.windows.getLastFocused.mockResolvedValue({ id: 2, type: 'popup', incognito: false });
    expect((await restoreGroup('g1')).ok).toBe(true);
    expect(c.windows.create).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://a.example/', incognito: false }));
    expect(c.tabs.create).toHaveBeenCalledTimes(1);
    expect(c.tabs.create.mock.calls[0]![0]).toMatchObject({ url: 'https://b.example/', windowId: 9 });
    expect(c.tabs.group).toHaveBeenCalledWith({ tabIds: [900, 100], createProperties: { windowId: 9 } });
  });

  it('closes the tabs it already opened when one cannot be created, and keeps no live link', async () => {
    c.tabs.create.mockResolvedValueOnce({ id: 100 }).mockRejectedValueOnce(new Error('boom'));
    const result = await restoreGroup('g1');
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    expect(c.tabs.remove).toHaveBeenCalledWith(100);
    expect(c.tabs.group).not.toHaveBeenCalled();
    expect(db.live).toEqual({});
  });

  it('rolls back when grouping fails', async () => {
    c.tabs.group.mockRejectedValue(new Error('no group'));
    expect((await restoreGroup('g1')).ok).toBe(false);
    expect(c.tabs.remove).toHaveBeenCalledTimes(2);
    expect(db.live).toEqual({});
  });

  it('brings an already open group forward instead of opening it twice', async () => {
    db.live = { g1: 7 };
    c.tabs.query.mockResolvedValue([{ id: 40, windowId: 4 }]);
    expect((await restoreGroup('g1')).ok).toBe(true);
    expect(c.tabs.create).not.toHaveBeenCalled();
    expect(c.tabs.update).toHaveBeenCalledWith(40, { active: true });
  });

  it('opens it fresh when the live group is gone', async () => {
    db.live = { g1: 7 };
    c.tabs.query.mockResolvedValue([]);
    expect((await restoreGroup('g1')).ok).toBe(true);
    expect(db.live).toEqual({ g1: 55 });
  });

  it('says so for a group that was deleted', async () => {
    db.groups = [];
    expect((await restoreGroup('g1')).ok).toBe(false);
  });
});

describe('stashGroup of a live group', () => {
  const tab = (id: number, url: string) => ({ id, windowId: 1, url, title: String(id), incognito: false });
  beforeEach(() => {
    c.tabGroups.get.mockResolvedValue({ id: 55, windowId: 1, title: 'Work', color: 'blue' });
    db.live = { g1: 55 };
  });

  it('keeps the card pinned when stashed again', async () => {
    db.groups = [{ ...saved, pinned: true }];
    c.tabs.query.mockResolvedValue([tab(1, 'https://a.example/')]);
    expect((await stashGroup(55, false)).ok).toBe(true);
    expect((db.groups as StashedGroup[])[0]).toMatchObject({ id: 'g1', pinned: true });
  });

  it('drops the live link when every tab of the group was closed', async () => {
    c.tabs.query.mockImplementation(async (q: { groupId?: number; windowId?: number }) =>
      q.groupId === 55 ? [tab(1, 'https://a.example/'), tab(2, 'https://b.example/')] : [{ id: 1 }, { id: 2 }, { id: 3 }],
    );
    expect((await stashGroup(55, true)).ok).toBe(true);
    expect(c.tabs.remove).toHaveBeenCalledWith([1, 2]);
    expect(db.live).toEqual({});
  });

  it('detaches the full card while tabs that cannot be stashed keep the group open', async () => {
    c.tabs.query.mockImplementation(async (q: { groupId?: number; windowId?: number }) =>
      q.groupId === 55 ? [tab(1, 'https://a.example/'), tab(2, 'chrome://settings')] : [{ id: 1 }, { id: 2 }, { id: 3 }],
    );
    expect((await stashGroup(55, true)).ok).toBe(true);
    expect(c.tabs.remove).toHaveBeenCalledWith([1]);
    expect(db.live).toEqual({});
    expect(db.detached).toEqual(['g1']);
  });

  it('detaches the full card when a tab of the group refuses to close', async () => {
    c.tabs.query.mockImplementation(async (q: { groupId?: number; windowId?: number }) =>
      q.groupId === 55 ? [tab(1, 'https://a.example/'), tab(2, 'https://b.example/')] : [{ id: 1 }, { id: 2 }, { id: 3 }],
    );
    c.tabs.remove.mockImplementation(async (ids: number | number[]) => {
      if (Array.isArray(ids) || ids === 2) throw new Error('Tabs cannot be edited right now');
    });
    Object.assign(c.tabs, { get: vi.fn(async (id: number) => ({ id })) });
    expect(await stashGroup(55, true)).toEqual({ ok: true });
    expect(c.tabs.remove).toHaveBeenCalledWith(1);
    expect((db.groups as StashedGroup[])[0]?.tabs).toHaveLength(2);
    expect(db.live).toEqual({});
    expect(db.detached).toEqual(['g1']);
  });

  it('keeps closed links after a partial close and does not reattach the incomplete group', async () => {
    const a = tab(1, 'https://a.example/');
    const b = tab(2, 'https://b.example/');
    const replacement = { ...tab(3, 'chrome://newtab') };
    let open = [a, b];
    db.groups = [{ ...saved, tabs: [{ url: a.url, title: a.title }, { url: b.url, title: b.title }] }];
    c.tabs.query.mockImplementation(async (query: { groupId?: number; windowId?: number }) =>
      query.groupId === 55 ? open : [...open, replacement]);
    c.tabs.get.mockImplementation(async (id: number) => {
      const found = open.find((item) => item.id === id);
      if (!found) throw new Error('tab is closed');
      return found;
    });
    c.tabs.remove.mockImplementation(async (ids: number | number[]) => {
      const list = Array.isArray(ids) ? ids : [ids];
      if (list.includes(b.id!)) throw new Error('Tabs cannot be edited right now');
      open = open.filter((item) => !list.includes(item.id!));
    });

    expect(await stashGroup(55, true)).toEqual({ ok: true });
    expect((db.groups as StashedGroup[])[0]?.tabs.map((item) => item.url)).toEqual([a.url, b.url]);
    expect(db.live).toEqual({});
    expect(db.detached).toEqual(['g1']);

    c.tabGroups.query.mockResolvedValue([{ id: 55, windowId: 1, title: 'Work', color: 'blue' }]);
    await syncLiveGroups(9);
    db.detached = []; // session storage is cleared on browser restart
    await syncLiveGroups(10);
    expect((db.groups as StashedGroup[])[0]?.tabs.map((item) => item.url)).toEqual([a.url, b.url]);
    expect(db.live).toEqual({});
  });

  it('keeps syncing a complete group when no tab closed', async () => {
    const a = tab(1, 'https://a.example/');
    c.tabs.query.mockImplementation(async (q) => q.groupId ? [a] : [a, { id: 2 }]);
    c.tabs.remove.mockRejectedValue(new Error('busy'));
    expect(await stashGroup(55, true)).toEqual({ ok: true });
    expect(db.live).toEqual({ g1: 55 });
    expect(db.detached).toEqual([]);
  });

  it('stays saved when the window closes before the replacement tab opens', async () => {
    c.tabs.query.mockResolvedValueOnce([tab(1, 'https://a.example/')]).mockResolvedValueOnce([{ id: 1 }]).mockResolvedValue([]);
    c.tabs.create.mockRejectedValue(new Error('No window with id: 1.'));
    expect(await stashGroup(55, true)).toEqual({ ok: true });
    expect(c.tabs.remove).not.toHaveBeenCalled();
    expect(db.live).toEqual({});
    expect(db.detached).toEqual(['g1']);
  });
});

it('stashes a loading group member by its pending URL', async () => {
  c.tabGroups.get.mockResolvedValue({ id: 55, windowId: 1 });
  c.tabs.query.mockResolvedValue([{ id: 6, url: '', pendingUrl: 'https://pending.test/' }]);
  expect((await stashGroup(55, false)).ok).toBe(true);
  expect((db.groups[0] as StashedGroup).tabs[0]?.url).toBe('https://pending.test/');
});

it('recreates a live group that closes during focus', async () => {
  db.live = { g1: 7 };
  c.tabs.query.mockResolvedValue([{ id: 40, windowId: 4 }]);
  c.tabGroups.update.mockRejectedValueOnce(new Error('closed'));
  expect((await restoreGroup('g1')).ok).toBe(true);
  expect(c.windows.update).toHaveBeenCalledWith(1, { focused: true });
  expect(db.live).toEqual({ g1: 55 });
});

it('preserves links when the group inventory fails', async () => {
  db.live = { g1: 7 };
  Object.assign(c.tabGroups, { query: vi.fn().mockRejectedValue(new Error('unavailable')) });
  await syncLiveGroups();
  expect(db.live).toEqual({ g1: 7 });
});

it('keeps the full mixed file group on Firefox after restoring the web tabs and syncing', async () => {
  vi.stubEnv('FIREFOX', 'true');
  try {
    db.groups = [{ ...saved, tabs: [{ url: 'file:///tmp/a' }, ...saved.tabs] }];
    c.tabGroups.query.mockResolvedValue([{ id: 55, windowId: 1, title: 'Work', color: 'blue' }]);
    c.tabs.query.mockResolvedValue([
      { url: 'https://a.example/', title: 'A', incognito: false },
      { url: 'https://b.example/', title: 'B', incognito: false },
    ]);
    expect((await restoreGroup('g1')).ok).toBe(true);
    expect(c.tabs.create.mock.calls.map(([tab]) => tab.url)).toEqual(['https://a.example/', 'https://b.example/']);
    expect(db.live).toEqual({});

    await syncLiveGroups(9);
    db.detached = []; // session storage is cleared on browser restart
    await syncLiveGroups(10);
    expect((db.groups as StashedGroup[])[0]?.tabs.map((tab) => tab.url)).toEqual([
      'file:///tmp/a',
      'https://a.example/',
      'chrome://settings',
      'https://b.example/',
    ]);
    expect(db.live).toEqual({});
  } finally {
    vi.unstubAllEnvs();
  }
});

describe('opening a card from Chrome or the shelf', () => {
  const group = { id: 8, windowId: 1, title: 'Work', color: 'blue' };
  const tabs = ['a', 'b', 'c'].map((name, id) => ({ id: id + 1, windowId: 1, url: 'https://' + name + '.example/' }));
  beforeEach(() => {
    db.groups = [{ ...saved, pinned: true, tabs: [saved.tabs[0], saved.tabs[2]] }];
    c.tabGroups.get.mockResolvedValue(group);
    c.tabGroups.query.mockResolvedValue([group]);
    c.tabs.query.mockImplementation(async ({ groupId }) => groupId === group.id ? tabs : []);
  });

  it('finds a native reopen before sync and updates the same pinned card', async () => {
    expect(await restoreGroup('g1', 'ask')).toEqual({ ok: true });
    expect(c.tabs.create).not.toHaveBeenCalled();
    expect(c.tabs.update).toHaveBeenCalledWith(1, { active: true });
    expect(db.live).toEqual({ g1: 8 });
    db.live = { g1: 7 }; // Chrome has already closed the old group
    await stashGroup(8, false);
    expect(db.groups).toHaveLength(1);
    expect(db.groups[0]).toMatchObject({ id: 'g1', pinned: true });
    expect((db.groups[0] as StashedGroup).tabs).toHaveLength(3);
  });

  it('does not auto-link two equally matching native copies', async () => {
    c.tabGroups.query.mockResolvedValue([group, { ...group, id: 9 }]);
    c.tabs.query.mockResolvedValue(tabs);
    await syncLiveGroups();
    expect(db.live).toEqual({});
    expect(await restoreGroup('g1', 'ask')).toMatchObject({ chooseGroupMode: true });
    expect(c.tabs.group).not.toHaveBeenCalled();
  });

  it('does not silently recreate a closed group or match a name alone', async () => {
    c.tabs.query.mockResolvedValue([tabs[2]]);
    expect(await restoreGroup('g1', 'ask')).toMatchObject({ chooseGroupMode: true });
    expect(c.tabs.create).not.toHaveBeenCalled();
    expect(await restoreGroup('g1', 'tabs')).toEqual({ ok: true });
    expect(c.tabs.create).toHaveBeenCalledTimes(2);
    expect(c.tabs.group).not.toHaveBeenCalled();
  });

  it('adds a URL once to a closed shelf group without opening or closing tabs', async () => {
    c.tabGroups.query.mockResolvedValue([]);
    c.tabs.get.mockResolvedValue(tabs[2]);
    for (let i = 0; i < 2; i++) expect(await addToGroup(3, 'saved:g1')).toEqual({ ok: true });
    expect((db.groups[0] as StashedGroup).tabs).toHaveLength(3);
    expect(c.tabs.group).not.toHaveBeenCalled();
    expect(c.tabs.create).not.toHaveBeenCalled();
    expect(c.tabs.remove).not.toHaveBeenCalled();
  });

  it('targets the clicked tab and existing group, and rejects private tabs', async () => {
    db.live = { g1: 8 };
    c.tabs.get.mockResolvedValueOnce({ ...tabs[2], incognito: true }).mockResolvedValue(tabs[2]);
    expect((await addToGroup(3, 'live:8')).ok).toBe(false);
    expect(c.tabs.group).not.toHaveBeenCalled();
    expect(await addToGroup(3, 'live:8')).toEqual({ ok: true });
    expect(c.tabs.group).toHaveBeenCalledWith({ groupId: 8, tabIds: [3] });
    expect((db.groups[0] as StashedGroup).tabs).toHaveLength(3);
  });
});
