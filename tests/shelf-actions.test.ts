import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The undoable actions of the shelf and the backup import, on an in-memory chrome.storage:
 * what is planned is planned from the stored lists under the lock, the undo says whether it applied,
 * and a failed import puts everything back.
 */

type Area = Record<string, unknown>;
const areas: Record<'local' | 'session' | 'sync' | 'managed', Area> = { local: {}, session: {}, sync: {}, managed: {} };
const failing = new Set<string>();
/** Keys that accept this many more writes, then refuse the next ones (a rollback that fails). */
const writesLeft = new Map<string, number>();

function makeArea(data: Area) {
  return {
    get: async (keys?: string | string[]) => {
      if (keys == null) return structuredClone(data);
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
    },
    set: async (items: Area) => {
      for (const k of Object.keys(items)) if (failing.has(k)) throw new Error('write failed');
      for (const k of Object.keys(items)) {
        const left = writesLeft.get(k);
        if (left === 0) throw new Error('undo failed');
        if (left !== undefined) writesLeft.set(k, left - 1);
      }
      for (const [k, v] of Object.entries(items)) data[k] = structuredClone(v);
    },
    remove: async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete data[k];
    },
    clear: async () => {
      for (const k of Object.keys(data)) delete data[k];
    },
    getBytesInUse: async (key?: string) => key
      ? (key in data ? new Blob([key + JSON.stringify(data[key])]).size : 0)
      : new Blob([JSON.stringify(data)]).size,
    onChanged: { addListener() {}, removeListener() {} },
  };
}

vi.stubGlobal('chrome', {
  runtime: { id: 'test-extension' },
  storage: Object.fromEntries(Object.entries(areas).map(([name, data]) => [name, makeArea(data)])),
});

const offers: Array<{ message: string; undo: () => Promise<unknown> | unknown }> = [];
vi.mock('../src/lib/undo.svelte', () => ({
  offerUndo: (message: string, undo: () => Promise<unknown> | unknown) => offers.push({ message, undo }),
  notifyFailure: vi.fn(),
}));
vi.mock('../src/lib/shelf-focus', () => ({
  planAfterRemoval: () => () => {},
  planAfterAnnotationRemoval: () => () => {},
  focusRestored: () => {},
}));
vi.mock('../src/lib/error-log', () => ({ logError: async () => {} }));

beforeEach(() => {
  for (const data of Object.values(areas)) for (const k of Object.keys(data)) delete data[k];
  failing.clear();
  writesLeft.clear();
  offers.length = 0;
  vi.resetModules();
});

const load = async () => ({
  actions: await import('../src/lib/shelf-actions'),
  shelf: await import('../src/lib/shelf-storage'),
  io: await import('../src/lib/backup-io'),
  storage: await import('../src/lib/storage'),
});

const tab = (id: string, url = `https://${id}.test/`, extra: Record<string, unknown> = {}) => ({ id, url, title: id, savedAt: 1, ...extra });
const group = (id: string, urls: string[]) => ({ id, title: id, color: 'blue' as const, savedAt: 1, tabs: urls.map((url) => ({ url, title: url })) });
const lastUndo = () => offers.at(-1)!.undo();

describe('addTabToGroup', () => {
  it('moves the tab into the group; a repeated call finds it gone', async () => {
    areas.local.stashedTabs = [tab('t', 'https://t.test/'), tab('u')];
    areas.local.stashedGroups = [group('g', ['https://x.test/'])];
    const { actions, shelf } = await load();
    expect(await actions.addTabToGroup('t', 'g')).toBe('added');
    expect((await shelf.stashedGroupsItem.getValue())[0]!.tabs.map((x) => x.url)).toEqual(['https://x.test/', 'https://t.test/']);
    expect((await shelf.stashedTabsItem.getValue()).map((x) => x.id)).toEqual(['u']);
    expect(await actions.addTabToGroup('t', 'g')).toBe('missing');
    expect((await shelf.stashedGroupsItem.getValue())[0]!.tabs).toHaveLength(2);
  });

  it('is a duplicate when the group has the page, and nothing moves', async () => {
    areas.local.stashedTabs = [tab('t', 'https://x.test/')];
    areas.local.stashedGroups = [group('g', ['https://x.test/'])];
    const { actions, shelf } = await load();
    expect(await actions.addTabToGroup('t', 'g')).toBe('duplicate');
    expect(await actions.addTabToGroup('t', 'g')).toBe('duplicate');
    expect(await shelf.stashedTabsItem.getValue()).toHaveLength(1);
    expect(offers).toHaveLength(0);
  });

  it('undo puts the tab back and says so; undoing twice does nothing the second time', async () => {
    areas.local.stashedTabs = [tab('t', 'https://t.test/', { annotations: [{ note: 'n' }] })];
    areas.local.stashedGroups = [group('g', ['https://x.test/'])];
    const { actions, shelf } = await load();
    await actions.addTabToGroup('t', 'g');
    expect(await lastUndo()).toBe(true);
    expect((await shelf.stashedTabsItem.getValue())[0]).toMatchObject({ id: 't', annotations: [{ note: 'n' }] });
    expect((await shelf.stashedGroupsItem.getValue())[0]!.tabs.map((x) => x.url)).toEqual(['https://x.test/']);
    expect(await lastUndo()).toBe(false);
    expect(await shelf.stashedTabsItem.getValue()).toHaveLength(1);
  });

  it('a failed write leaves both lists as they were', async () => {
    areas.local.stashedTabs = [tab('t')];
    areas.local.stashedGroups = [group('g', ['https://x.test/'])];
    const { actions, shelf } = await load();
    failing.add('stashedTabs');
    expect(await actions.addTabToGroup('t', 'g')).toBe('failed');
    expect((await shelf.stashedGroupsItem.getValue())[0]!.tabs).toHaveLength(1);
    expect(await shelf.stashedTabsItem.getValue()).toHaveLength(1);
  });
});

describe('moveOutOfGroup', () => {
  it('finds the link by its address when the group changed, and refuses when it is gone', async () => {
    areas.local.stashedTabs = [];
    areas.local.stashedGroups = [group('g', ['https://a.test/', 'https://b.test/', 'https://c.test/'])];
    const { actions, shelf } = await load();
    expect(await actions.moveOutOfGroup('g', 0, 'https://c.test/')).toBe('moved');
    expect((await shelf.stashedTabsItem.getValue()).map((x) => x.url)).toEqual(['https://c.test/']);
    expect((await shelf.stashedGroupsItem.getValue())[0]!.tabs.map((x) => x.url)).toEqual(['https://a.test/', 'https://b.test/']);
    const before = structuredClone(areas.local);
    expect(await actions.moveOutOfGroup('g', 0, 'https://gone.test/')).toBe('missing');
    expect(areas.local).toEqual(before);
  });

  it('does not offer an undo or leave a tab behind when nothing moved', async () => {
    areas.local.stashedTabs = [];
    areas.local.stashedGroups = [group('g', ['https://a.test/'])];
    const { actions, shelf } = await load();
    expect(await actions.moveOutOfGroup('nope', 0)).toBe('missing');
    expect(offers).toHaveLength(0);
    expect(await shelf.stashedTabsItem.getValue()).toEqual([]);
  });

  it('a group write that fails takes the created tab back', async () => {
    areas.local.stashedTabs = [];
    areas.local.stashedGroups = [group('g', ['https://a.test/', 'https://b.test/'])];
    const { actions, shelf } = await load();
    failing.add('stashedGroups');
    expect(await actions.moveOutOfGroup('g', 0)).toBe('failed');
    expect(await shelf.stashedTabsItem.getValue()).toEqual([]);
    expect((await shelf.stashedGroupsItem.getValue())[0]!.tabs).toHaveLength(2);
  });

  it('the undo keeps the new tab when it gained a note meanwhile', async () => {
    areas.local.stashedTabs = [];
    areas.local.stashedGroups = [group('g', ['https://a.test/', 'https://b.test/'])];
    const { actions, shelf } = await load();
    await actions.moveOutOfGroup('g', 1);
    await shelf.updateItem(shelf.stashedTabsItem, (list) => list.map((x) => ({ ...x, annotations: [{ note: 'kept' }] })));
    expect(await lastUndo()).toBe(true);
    expect((await shelf.stashedTabsItem.getValue()).map((x) => x.url)).toEqual(['https://b.test/']);
    expect((await shelf.stashedGroupsItem.getValue())[0]!.tabs.map((x) => x.url)).toEqual(['https://a.test/', 'https://b.test/']);
  });

  it('the undo says false and changes nothing when the group is gone', async () => {
    areas.local.stashedTabs = [];
    areas.local.stashedGroups = [group('g', ['https://a.test/', 'https://b.test/'])];
    const { actions, shelf } = await load();
    await actions.moveOutOfGroup('g', 1);
    await shelf.updateItem(shelf.stashedGroupsItem, () => []);
    expect(await lastUndo()).toBe(false);
    expect((await shelf.stashedTabsItem.getValue()).map((x) => x.url)).toEqual(['https://b.test/']);
  });
});

describe('moveLinkToGroup', () => {
  it('uses the expected address, and the undo reports', async () => {
    areas.local.stashedGroups = [group('a', ['https://1.test/', 'https://2.test/']), group('b', ['https://3.test/'])];
    const { actions, shelf } = await load();
    expect(await actions.moveLinkToGroup('a', 0, 'b', 'https://2.test/')).toBe('moved');
    let groups = await shelf.stashedGroupsItem.getValue();
    expect(groups.map((g) => g.tabs.map((x) => x.url))).toEqual([['https://1.test/'], ['https://3.test/', 'https://2.test/']]);
    expect(await actions.moveLinkToGroup('a', 0, 'b', 'https://nope/')).toBe('missing');
    expect(await lastUndo()).toBe(true);
    groups = await shelf.stashedGroupsItem.getValue();
    expect(groups.map((g) => g.tabs.map((x) => x.url))).toEqual([['https://1.test/', 'https://2.test/'], ['https://3.test/']]);
    expect(await lastUndo()).toBe(false);
  });
});

describe('deleteAnnotation and deleteTabs', () => {
  it('deletes the expected annotation, not whatever sits at the position', async () => {
    areas.local.stashedTabs = [tab('t', undefined, { annotations: [{ note: 'a' }, { note: 'b' }, { note: 'c' }] })];
    const { actions, shelf } = await load();
    expect(await actions.deleteAnnotation('t', 0, { note: 'c' })).toBe(true);
    expect((await shelf.stashedTabsItem.getValue())[0]!.annotations).toEqual([{ note: 'a' }, { note: 'b' }]);
    expect(await actions.deleteAnnotation('t', 0, { note: 'gone' })).toBe(false);
    expect((await shelf.stashedTabsItem.getValue())[0]!.annotations).toHaveLength(2);
  });

  it('undo of a tab removal merges into the entry that took its address', async () => {
    areas.local.stashedTabs = [tab('t', 'https://a.test/', { annotations: [{ note: 'keep' }], pinned: true })];
    const { actions, shelf } = await load();
    await actions.deleteTabs(['t']);
    await shelf.updateItem(shelf.stashedTabsItem, (list) => [...list, tab('again', 'https://a.test/')]);
    expect(await lastUndo()).toBe(true);
    const list = await shelf.stashedTabsItem.getValue();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'again', annotations: [{ note: 'keep' }], pinned: true });
  });
});

describe('applyImport', () => {
  const incoming = () => ({
    sites: [{ id: 'n1', title: 'N', url: 'https://n.test/' }],
    stashedTabs: [tab('nt', 'https://nt.test/')],
    stashedGroups: [group('ng', ['https://ng.test/'])],
    dismissedSuggestions: ['new.com'],
    settings: { enabled: false },
  });
  const seed = () => {
    areas.local.sites = [{ id: 'o1', title: 'O', url: 'https://o.test/' }];
    areas.local.stashedTabs = [tab('ot', 'https://ot.test/')];
    areas.local.stashedGroups = [group('og', ['https://og.test/'])];
    areas.local.dismissedSuggestions = ['old.com'];
    areas.local.settings = { enabled: true, threshold: 200 };
  };

  it('replaces settings with file values over defaults and detaches live groups', async () => {
    seed();
    const { io, storage } = await load();
    areas.session.liveGroups = { og: 42 };
    await io.applyImport(incoming(), 'replace');
    expect(areas.session.liveGroups).toEqual({});
    expect(areas.local.sites).toEqual(incoming().sites);
    expect(areas.local.dismissedSuggestions).toEqual(['new.com']);
    expect(await storage.loadSettings()).toMatchObject({ enabled: false, threshold: storage.DEFAULT_SETTINGS.threshold });
  });

  it('puts back data, dismissed hosts and settings when a write fails', async () => {
    for (const key of ['stashedGroups', 'settings']) {
      seed();
      const before = structuredClone(areas.local);
      const { io } = await load();
      failing.add(key);
      await expect(io.applyImport(incoming(), 'replace')).rejects.toThrow();
      failing.clear();
      for (const k of ['sites', 'stashedTabs', 'stashedGroups', 'dismissedSuggestions', 'settings']) expect(areas.local[k], `${key}: ${k}`).toEqual(before[k]);
      vi.resetModules();
    }
  });

  it('restores the live and detached group links when a later write fails', async () => {
    seed();
    areas.session.liveGroups = { og: 42 };
    areas.session.detachedGroups = ['kept'];
    const { io } = await load();
    failing.add('stashedGroups');
    await expect(io.applyImport(incoming(), 'replace')).rejects.toThrow('write failed');
    expect(areas.session.liveGroups).toEqual({ og: 42 });
    expect(areas.session.detachedGroups).toEqual(['kept']);
  });

  it('runs every rollback and rethrows the original error when one rollback fails', async () => {
    seed();
    const before = structuredClone(areas.local);
    areas.session.liveGroups = { og: 42 };
    const { io } = await load();
    failing.add('stashedGroups');
    writesLeft.set('stashedTabs', 1); // the import write goes through, putting it back fails
    await expect(io.applyImport(incoming(), 'replace')).rejects.toThrow('write failed');
    expect(areas.local.stashedTabs).toEqual(incoming().stashedTabs);
    for (const k of ['sites', 'settings', 'stashedGroups', 'dismissedSuggestions']) expect(areas.local[k], k).toEqual(before[k]);
    expect(areas.session.liveGroups).toEqual({ og: 42 });
  });

  it('merges against what is stored at the moment of the write, not an earlier read', async () => {
    seed();
    const { io, shelf } = await load();
    // a stash that lands between the file being read and the import running
    await shelf.updateItem(shelf.stashedTabsItem, (list) => [tab('hotkey', 'https://hotkey.test/'), ...list]);
    await io.applyImport(incoming(), 'merge');
    const ids = (await shelf.stashedTabsItem.getValue()).map((x) => x.id);
    expect(ids).toEqual(['nt', 'hotkey', 'ot']);
  });
});

it('uses net growth for imports and restores a lifted limit before a large write', async () => {
  const { io, storage } = await load();
  const large = 'x'.repeat(storage.STORAGE_SOFT_LIMIT + 10);
  const file = { sites: [], stashedGroups: [], dismissedSuggestions: [], stashedTabs: [tab('a', 'https://a/', { title: large })], settings: { liftStorageLimit: true } };
  await io.applyImport(file, 'replace');
  expect((await storage.loadSettings()).liftStorageLimit).toBe(true);
  await storage.updateSettings({ liftStorageLimit: false });
  await io.applyImport({ ...file, settings: {}, stashedTabs: [], sites: [{ id: 's', url: 'https://s/', title: large.slice(0, -2048) }] }, 'replace');
  expect(areas.local.stashedTabs).toEqual([]);
  expect((await storage.loadSettings()).liftStorageLimit).toBe(false);
});

describe('updateShelf near the storage limit', () => {
  const fill = (storage: { STORAGE_SOFT_LIMIT: number }) => 'x'.repeat(storage.STORAGE_SOFT_LIMIT - 4096);

  it('lets a change that only moves data through, whatever the total', async () => {
    const { shelf, storage } = await load();
    areas.local.stashedTabs = [tab('t', 'https://t.test/', { title: fill(storage) })];
    areas.local.stashedGroups = [group('g', [])];
    const result = await shelf.updateShelf((tabs, groups) => ({
      tabs: [],
      groups: groups.map((g) => ({ ...g, tabs: tabs.map((x) => ({ url: x.url, title: x.title })) })),
      result: 'moved',
    }));
    expect(result).toBe('moved');
    expect(areas.local.stashedTabs).toEqual([]);
    expect((areas.local.stashedGroups as Array<{ tabs: unknown[] }>)[0]!.tabs).toHaveLength(1);
  });

  it('refuses net growth past the limit and writes neither list', async () => {
    const { shelf, storage } = await load();
    areas.local.stashedTabs = [tab('t', 'https://t.test/', { title: fill(storage) })];
    areas.local.stashedGroups = [group('g', [])];
    const before = structuredClone(areas.local);
    await expect(shelf.updateShelf((tabs, groups) => ({
      tabs: [...tabs, tab('u', 'https://u.test/')],
      groups: [...groups, group('big', ['https://big.test/'.padEnd(8192, 'b')])],
      result: 'grown',
    }))).rejects.toThrow('storage quota exceeded');
    expect(areas.local).toEqual(before);
  });
});
