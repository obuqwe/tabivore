import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StashedGroup } from '../src/lib/shelf';
import { findSavedGroup, snapshotGroup, syncedGroup } from '../src/lib/group-sync';

const db = vi.hoisted(() => ({
  groups: [] as unknown[],
  live: {} as Record<string, number>,
  detached: [] as string[],
  syncGroups: true,
}));

vi.mock('../src/lib/shelf-storage', () => {
  const item = (key: 'groups' | 'live') => ({ key, getValue: async () => db[key] });
  return {
    stashedTabsItem: { key: 'tabs', getValue: async () => [] },
    stashedGroupsItem: item('groups'),
    liveGroupsItem: item('live'),
    detachedGroupsItem: { getValue: async () => db.detached },
    updateItem: async (it: { key: 'groups' | 'live' }, fn: (v: unknown) => unknown) => {
      (db as Record<string, unknown>)[it.key] = fn(db[it.key]);
    },
  };
});
vi.mock('../src/lib/storage', () => ({ loadSettings: async () => ({ syncGroups: db.syncGroups }) }));
vi.mock('../src/lib/locale-prefs', () => ({ ensureLocale: async () => {} }));
vi.mock('../src/lib/action', () => ({ syncActionTitle: async () => {} }));
vi.mock('../src/lib/error-log', () => ({ logError: async () => {} }));
// The icon cache is Firefox-only and needs the extension's storage; stashing must not wait for it.
vi.mock('../src/lib/site-icons', () => ({ rememberTabIcons: async () => {} }));

import { syncLiveGroups } from '../src/lib/stash';

const work: StashedGroup = {
  id: 'g1',
  title: 'Work',
  color: 'blue',
  savedAt: 1,
  pinned: true,
  tabs: [
    { url: 'https://a.example/', title: 'A' },
    { url: 'https://b.example/', title: 'B' },
  ],
};

describe('snapshotGroup and syncedGroup', () => {
  it('keeps only tabs that can be saved, in order', () => {
    const snap = snapshotGroup({ title: 'Work', color: 'blue' }, [
      { url: 'https://a.example/', title: 'A' },
      { url: 'chrome://settings', title: 'S' },
      { url: 'https://c.example/', title: '' },
    ]);
    expect(snap.tabs).toEqual([
      { url: 'https://a.example/', title: 'A' },
      { url: 'https://c.example/', title: 'https://c.example/' },
    ]);
  });

  it('returns nothing when the open group matches the card', () => {
    expect(syncedGroup(work, { title: 'Work', color: 'blue', tabs: work.tabs }, 5)).toBeUndefined();
  });

  it('takes the new tabs, name and color and keeps the pin', () => {
    const tabs = [...work.tabs, { url: 'https://c.example/', title: 'C' }];
    expect(syncedGroup(work, { title: 'Job', color: 'red', tabs }, 5)).toEqual({ ...work, title: 'Job', color: 'red', tabs, savedAt: 5 });
  });

  it('never empties a card', () => {
    expect(syncedGroup(work, { title: 'Work', color: 'blue', tabs: [] }, 5)).toBeUndefined();
  });

  it('takes the address a tab is still going to', () => {
    const snap = snapshotGroup({ title: 'Work', color: 'blue' }, [{ pendingUrl: 'https://a.example/', title: '' }]);
    expect(snap.tabs).toEqual([{ url: 'https://a.example/', title: 'https://a.example/' }]);
  });

  it('keeps the saved title when the page shows only its address (offline, an error page)', () => {
    const bare = [
      { url: 'https://a.example/', title: 'a.example' },
      { url: 'https://b.example/', title: 'https://b.example/' },
    ];
    expect(syncedGroup(work, { title: 'Work', color: 'blue', tabs: bare }, 5)).toBeUndefined();
  });
});

describe('findSavedGroup', () => {
  const snap = { title: 'Work', color: 'blue' as const, tabs: [{ url: 'https://a.example/', title: 'A' }] };

  it('finds the card by name, color and at least half of its addresses', () => {
    expect(findSavedGroup(snap, [work], new Set())).toBe('g1');
  });

  it('skips cards already tied, other names and colors, and unnamed groups', () => {
    expect(findSavedGroup(snap, [work], new Set(['g1']))).toBeUndefined();
    expect(findSavedGroup({ ...snap, color: 'red' }, [work], new Set())).toBeUndefined();
    expect(findSavedGroup({ ...snap, title: '' }, [{ ...work, title: '' }], new Set())).toBeUndefined();
  });

  it('needs enough shared addresses and a single match', () => {
    const three = { ...work, tabs: [...work.tabs, { url: 'https://c.example/', title: 'C' }] };
    expect(findSavedGroup(snap, [three], new Set())).toBeUndefined();
    expect(findSavedGroup(snap, [work, { ...work, id: 'g2' }], new Set())).toBeUndefined();
  });
});

describe('syncLiveGroups', () => {
  let groups: { id: number; title: string; color: string; windowId: number }[];
  let tabsByGroup: Record<number, { url: string; title: string; incognito?: boolean }[]>;

  beforeEach(() => {
    db.groups = [work];
    db.live = { g1: 7 };
    db.syncGroups = true;
    db.detached = [];
    groups = [{ id: 7, title: 'Work', color: 'blue', windowId: 1 }];
    tabsByGroup = { 7: [...work.tabs] };
    (globalThis as unknown as { chrome: unknown }).chrome = {
      tabGroups: { query: vi.fn(async () => groups) },
      tabs: { query: vi.fn(async ({ groupId }: { groupId: number }) => tabsByGroup[groupId] ?? []) },
    };
  });

  it('saves a tab added to an open group', async () => {
    tabsByGroup[7]!.push({ url: 'https://c.example/', title: 'C' });
    await syncLiveGroups(9);
    expect((db.groups[0] as StashedGroup).tabs.map((t) => t.url)).toEqual(['https://a.example/', 'https://b.example/', 'https://c.example/']);
    expect((db.groups[0] as StashedGroup).savedAt).toBe(9);
  });

  it('waits while a tab of the group is still loading, and keeps the tie', async () => {
    tabsByGroup[7] = [{ url: 'https://a.example/', title: 'a.example', status: 'loading' } as never];
    await syncLiveGroups(9);
    expect(db.groups[0]).toBe(work);
    expect(db.live).toEqual({ g1: 7 });
  });

  it('does nothing while the setting is off', async () => {
    db.syncGroups = false;
    tabsByGroup[7] = [{ url: 'https://c.example/', title: 'C' }];
    await syncLiveGroups(9);
    expect(db.groups[0]).toBe(work);
  });

  it('keeps the card and drops the tie when the group is closed', async () => {
    groups = [];
    await syncLiveGroups(9);
    expect(db.groups[0]).toBe(work);
    expect(db.live).toEqual({});
  });

  it('does not reattach imported cards by their name and overlapping URLs', async () => {
    db.live = {};
    db.detached = ['g1'];
    tabsByGroup[7]!.push({ url: 'https://other.example/', title: 'other' });
    await syncLiveGroups(9);
    expect(db.live).toEqual({});
    expect(db.groups[0]).toBe(work);
  });

  it('ties a group again after a restart gave it a new id', async () => {
    db.live = {};
    groups = [{ id: 42, title: 'Work', color: 'blue', windowId: 1 }];
    tabsByGroup = { 42: [...work.tabs, { url: 'https://c.example/', title: 'C' }] };
    await syncLiveGroups(9);
    expect(db.live).toEqual({ g1: 42 });
    expect((db.groups[0] as StashedGroup).tabs).toHaveLength(3);
  });

  it('leaves groups that were never saved alone', async () => {
    db.live = {};
    groups = [{ id: 42, title: 'Other', color: 'red', windowId: 1 }];
    tabsByGroup = { 42: [{ url: 'https://z.example/', title: 'Z' }] };
    await syncLiveGroups(9);
    expect(db.groups[0]).toBe(work);
    expect(db.live).toEqual({});
  });
});
