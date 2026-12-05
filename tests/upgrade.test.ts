import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Updating the extension over data written by older versions: old stored shapes go through the real
 * load paths (storage migrations, loadSettings, backup import) on an in-memory chrome.storage.
 * Storage migrations run when a module is first imported, so each test seeds the store first and
 * only then imports the modules afresh.
 */

type Area = Record<string, unknown>;
let areas: Record<'local' | 'session' | 'sync' | 'managed', Area>;

function makeArea(data: Area) {
  return {
    get: async (keys?: string | string[]) => {
      if (keys == null) return structuredClone(data);
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
    },
    set: async (items: Area) => {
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

// @wxt-dev/browser is loaded once per worker and keeps the first `chrome` it saw, so the stub is
// created once and the areas are emptied between tests.
areas = { local: {}, session: {}, sync: {}, managed: {} };
vi.stubGlobal('chrome', {
  runtime: { id: 'test-extension' },
  storage: Object.fromEntries(Object.entries(areas).map(([name, data]) => [name, makeArea(data)])),
});

beforeEach(() => {
  for (const data of Object.values(areas)) for (const k of Object.keys(data)) delete data[k];
  vi.resetModules();
});

const modules = async () => ({
  storage: await import('../src/lib/storage'),
  shelf: await import('../src/lib/shelf-storage'),
  io: await import('../src/lib/backup-io'),
  backup: await import('../src/lib/backup'),
});

/** Settings as v1 of the extension (before stashOnIconClick / shelfDensity existed). */
const OLD_SETTINGS = { language: 'ru', theme: 'dark', enabled: false, threshold: 250, excludedHosts: ['a.com'], autoArchive: true };

describe('settings from older versions', () => {
  it('fills the fields an old version never wrote, and keeps what it wrote', async () => {
    areas.local.settings = OLD_SETTINGS;
    const { storage } = await modules();
    const s = await storage.loadSettings();
    expect(s).toMatchObject(OLD_SETTINGS);
    expect(s.shelfDensity).toBe('standard');
    expect(s.stashOnIconClick).toBe(true);
    expect(s.closeAfterStash).toBe(false);
    expect(s.autoArchiveAfterHours).toBe(12);
    expect(s.timeFormat).toBe('auto');
    expect(Object.keys(s).sort()).toEqual(Object.keys(storage.DEFAULT_SETTINGS).sort());
  });

  it('survives a stored confirmDelete (field removed later): it neither breaks loading nor reaches an import', async () => {
    areas.local.settings = { ...OLD_SETTINGS, confirmDelete: false, shelfDensity: 'compact' };
    const { storage, backup, io } = await modules();
    const s = await storage.loadSettings();
    expect(s.shelfDensity).toBe('compact');
    expect(s.enabled).toBe(false);
    // the stale key is exported, but the importer drops it
    const file = backup.buildBackup(await io.readAll());
    const parsed = backup.parseBackup(JSON.stringify(file), { ...storage.DEFAULT_SETTINGS });
    expect(parsed.ok && 'confirmDelete' in parsed.data.settings).toBe(false);
    expect(parsed.ok && parsed.data.settings.shelfDensity).toBe('compact');
  });

  it('updateSettings keeps old fields and unknown keys alongside new ones', async () => {
    areas.local.settings = { ...OLD_SETTINGS, confirmDelete: true };
    const { storage } = await modules();
    await storage.updateSettings({ shelfDensity: 'detailed' });
    expect(areas.local.settings).toMatchObject({ ...OLD_SETTINGS, shelfDensity: 'detailed' });
  });

  it('empty or missing settings give the defaults', async () => {
    const { storage } = await modules();
    expect(await storage.loadSettings()).toEqual(storage.DEFAULT_SETTINGS);
    areas.local.settings = {};
    vi.resetModules();
    expect(await (await modules()).storage.loadSettings()).toEqual(storage.DEFAULT_SETTINGS);
  });

  it('an invalid stored density reads as standard', async () => {
    areas.local.settings = { shelfDensity: 'huge' };
    const { storage } = await modules();
    expect(storage.cleanDensity((await storage.loadSettings()).shelfDensity)).toBe('standard');
  });
});

describe('stored shelf data from older versions', () => {
  it('v1 tabs (one quote/note, no pinned/source) become annotations; nothing is lost', async () => {
    areas.local.stashedTabs = [
      { id: 'a', url: 'https://a.example/', title: 'A', savedAt: 1, quote: 'q', note: 'n' },
      { id: 'b', url: 'https://b.example/', title: 'B', savedAt: 2, quote: 'only quote' },
      { id: 'c', url: 'https://c.example/', title: 'C', savedAt: 3, note: 'only note' },
      { id: 'd', url: 'https://d.example/', title: 'D', savedAt: 4 },
      { id: 'e', url: 'https://e.example/', title: 'E', savedAt: 5, source: 'auto' },
    ];
    const { shelf } = await modules();
    expect(await shelf.stashedTabsItem.getValue()).toEqual([
      { id: 'a', url: 'https://a.example/', title: 'A', savedAt: 1, annotations: [{ quote: 'q', note: 'n' }] },
      { id: 'b', url: 'https://b.example/', title: 'B', savedAt: 2, annotations: [{ quote: 'only quote' }] },
      { id: 'c', url: 'https://c.example/', title: 'C', savedAt: 3, annotations: [{ note: 'only note' }] },
      { id: 'd', url: 'https://d.example/', title: 'D', savedAt: 4 },
      { id: 'e', url: 'https://e.example/', title: 'E', savedAt: 5, source: 'auto' },
    ]);
    expect(await shelf.stashedTabsItem.getMeta()).toMatchObject({ v: 2 });
  });

  it('tabs already in the v2 shape are left alone (annotations, pinned)', async () => {
    const tabs = [{ id: 'a', url: 'https://a.example/', title: 'A', savedAt: 1, annotations: [{ quote: 'q' }, { note: 'n' }], pinned: true }];
    areas.local.stashedTabs = tabs;
    areas['local']['stashedTabs$'] = { v: 2 };
    const { shelf } = await modules();
    expect(await shelf.stashedTabsItem.getValue()).toEqual(tabs);
  });

  it('migrating twice is harmless: the second start sees v2 and does not rewrite', async () => {
    areas.local.stashedTabs = [{ id: 'a', url: 'https://a.example/', title: 'A', savedAt: 1, quote: 'q' }];
    await (await modules()).shelf.stashedTabsItem.getValue();
    const after = structuredClone(areas.local.stashedTabs);
    vi.resetModules();
    expect(await (await modules()).shelf.stashedTabsItem.getValue()).toEqual(after);
  });

  it('v1 groups: the stored word "Untitled" (any language) becomes an empty title; pinned absent stays absent', async () => {
    areas.local.stashedGroups = [
      { id: 'g1', title: 'Untitled', color: 'red', tabs: [{ url: 'https://a.example/', title: 'A' }], savedAt: 1 },
      { id: 'g2', title: 'Работа', color: 'blue', tabs: [{ url: 'https://b.example/', title: 'B' }], savedAt: 2 },
    ];
    const { shelf } = await modules();
    const groups = await shelf.stashedGroupsItem.getValue();
    expect(groups.map((g) => g.title)).toEqual(['', 'Работа']);
    expect(groups.every((g) => !('pinned' in g))).toBe(true);
    expect(groups[1]).toEqual({ id: 'g2', title: 'Работа', color: 'blue', tabs: [{ url: 'https://b.example/', title: 'B' }], savedAt: 2 });
  });

  it('missing stores come back as empty lists; bookmark tree defaults to the bar', async () => {
    const { shelf } = await modules();
    expect(await shelf.sitesItem.getValue()).toEqual([]);
    expect(await shelf.stashedTabsItem.getValue()).toEqual([]);
    expect(await shelf.stashedGroupsItem.getValue()).toEqual([]);
    expect(await shelf.bookmarkOpenItem.getValue()).toEqual(['1']);
  });

  it('a fresh install writes the current version, so nothing is migrated later', async () => {
    const { shelf } = await modules();
    await shelf.stashedTabsItem.setValue([{ id: 'a', url: 'https://a.example/', title: 'A', savedAt: 1, annotations: [{ quote: 'q' }] }]);
    expect(areas.local['stashedTabs$']).toMatchObject({ v: 2 });
  });

  it('unknown extra keys on stored entries survive a read and an update', async () => {
    areas.local.stashedTabs = [{ id: 'a', url: 'https://a.example/', title: 'A', savedAt: 1, future: { x: 1 } }];
    const { shelf } = await modules();
    await shelf.updateItem(shelf.stashedTabsItem, (list) => list.map((t) => ({ ...t, pinned: true })));
    expect((areas.local.stashedTabs as Array<Record<string, unknown>>)[0]).toMatchObject({ future: { x: 1 }, pinned: true });
  });
});

describe('importing backup files from older versions', () => {
  const oldFile = (version: number, app = 'arc-back') =>
    JSON.stringify({
      app,
      version,
      exportedAt: 1,
      data: {
        sites: [{ id: 's', url: 'https://s.example/', title: 'S' }],
        stashedTabs: [
          { id: 'a', url: 'https://a.example/', title: 'A', savedAt: 10, quote: 'q', note: 'n' },
          { id: 'b', url: 'https://b.example/', title: 'B', savedAt: 20, source: 'auto' },
          { id: 'c', url: 'https://c.example/', title: 'C', savedAt: 30, annotations: [{ quote: 'x', note: 'y' }, { note: '  ' }, { quote: 'z' }] },
        ],
        stashedGroups: [{ id: 'g', title: 'G', color: 'green', tabs: [{ url: 'https://g.example/', title: 'G' }], savedAt: 5 }],
        dismissedSuggestions: ['x.com'],
        settings: { language: 'ru', confirmDelete: false, theme: 'dark', somethingNew: 1 },
      },
    });

  it('a version 1 file (legacy app name) keeps everything and drops unknown settings', async () => {
    const { io, backup } = await modules();
    const r = io.parseBackupFile(oldFile(1));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.sites).toHaveLength(1);
    expect(r.data.stashedTabs.find((t) => t.id === 'a')?.annotations).toEqual([{ quote: 'q', note: 'n' }]);
    expect(r.data.stashedTabs.find((t) => t.id === 'c')?.annotations).toEqual([{ quote: 'x', note: 'y' }, { quote: 'z' }]);
    expect(r.data.stashedTabs.find((t) => t.id === 'b')).toMatchObject({ source: 'auto' });
    expect(r.data.stashedGroups[0]).toMatchObject({ id: 'g', color: 'green' });
    expect(r.data.settings).toEqual({ language: 'ru', theme: 'dark' });
    expect(backup.BACKUP_VERSION).toBeGreaterThanOrEqual(1);
  });

  it('replace-import over an old store gives defaults for settings the file lacks (old ones are not kept)', async () => {
    areas.local.settings = { ...OLD_SETTINGS, confirmDelete: true };
    const { io, storage } = await modules();
    const r = io.parseBackupFile(oldFile(1, 'tabivore'));
    if (!r.ok) throw new Error('parse');
    await io.applyImport(r.data, 'replace');
    const s = await storage.loadSettings();
    expect(s.language).toBe('ru');
    expect(s.shelfDensity).toBe('standard');
    expect(s.stashOnIconClick).toBe(true);
    expect(s.enabled).toBe(storage.DEFAULT_SETTINGS.enabled);
  });

  it('merge-import adds the file to old stored data and loses nothing of either', async () => {
    areas.local.stashedTabs = [{ id: 'old', url: 'https://old.example/', title: 'Old', savedAt: 99, quote: 'legacy' }];
    areas.local.stashedGroups = [{ id: 'og', title: 'Untitled', color: 'red', tabs: [{ url: 'https://o.example/', title: 'O' }], savedAt: 1 }];
    areas.local.settings = OLD_SETTINGS;
    const { io, shelf, storage } = await modules();
    const r = io.parseBackupFile(oldFile(1));
    if (!r.ok) throw new Error('parse');
    await io.applyImport(r.data, 'merge');
    const tabs = await shelf.stashedTabsItem.getValue();
    expect(tabs.map((t) => t.id).sort()).toEqual(['a', 'b', 'c', 'old']);
    expect(tabs.find((t) => t.id === 'old')?.annotations).toEqual([{ quote: 'legacy' }]);
    expect(tabs.map((t) => t.id)).toEqual(['c', 'b', 'a', 'old']); // the file's new tabs on top (newest first); yours keep their place
    expect((await shelf.stashedGroupsItem.getValue()).map((g) => [g.id, g.title])).toEqual([['g', 'G'], ['og', '']]);
    expect(await shelf.dismissedSuggestionsItem.getValue()).toEqual(['x.com']);
    expect((await storage.loadSettings()).language).toBe('ru');
    expect((await storage.loadSettings()).excludedHosts).toEqual(['a.com']);
  });
});

describe('data of the current version survives export and import', () => {
  it('pinned tabs and groups, annotations, source and settings go export -> replace import on a clean profile unchanged', async () => {
    areas.local.settings = { shelfDensity: 'detailed', stashOnIconClick: false, closeAfterStash: true, excludedHosts: ['z.com'] };
    areas.local.sites = [{ id: 's', url: 'https://s.example/', title: 'S' }];
    areas.local.stashedTabs = [
      { id: 'a', url: 'https://a.example/', title: 'A', savedAt: 1, pinned: true, annotations: [{ quote: 'q', note: 'n' }, { note: 'm' }] },
      { id: 'b', url: 'https://b.example/', title: 'B', savedAt: 2, source: 'auto' },
    ];
    areas['local']['stashedTabs$'] = { v: 2 };
    areas.local.stashedGroups = [{ id: 'g', title: 'G', color: 'pink', tabs: [{ url: 'https://g.example/', title: 'G' }], savedAt: 3, pinned: true }];
    areas['local']['stashedGroups$'] = { v: 2 };
    areas.local.dismissedSuggestions = ['d.com'];

    let before = await modules();
    const original = await before.io.readAll();
    const json = JSON.stringify(before.backup.buildBackup(original));

    // a clean profile
    for (const k of Object.keys(areas.local)) delete areas.local[k];
    vi.resetModules();
    const after = await modules();
    const parsed = after.io.parseBackupFile(json);
    if (!parsed.ok) throw new Error('parse');
    await after.io.applyImport(parsed.data, 'replace');
    const restored = await after.io.readAll();

    expect(restored.stashedTabs).toEqual(original.stashedTabs);
    expect(restored.stashedGroups).toEqual(original.stashedGroups);
    expect(restored.stashedTabs.find((t) => t.id === 'a')?.pinned).toBe(true);
    expect(restored.stashedGroups[0]!.pinned).toBe(true);
    expect(restored.sites).toEqual(original.sites);
    expect(restored.dismissedSuggestions).toEqual(['d.com']);
    expect(restored.settings).toEqual(original.settings);
    expect(restored.settings).toMatchObject({ shelfDensity: 'detailed', stashOnIconClick: false, closeAfterStash: true, excludedHosts: ['z.com'] });
  });

  it('merge-import of a file with pins keeps them, and keeps the pins already stored', async () => {
    areas.local.stashedTabs = [{ id: 'mine', url: 'https://mine.example/', title: 'M', savedAt: 5, pinned: true }];
    areas['local']['stashedTabs$'] = { v: 2 };
    const { io, shelf, backup } = await modules();
    const file = backup.buildBackup({
      sites: [],
      stashedTabs: [{ id: 'theirs', url: 'https://theirs.example/', title: 'T', savedAt: 6, pinned: true }],
      stashedGroups: [],
      dismissedSuggestions: [],
      settings: {},
    });
    const parsed = io.parseBackupFile(JSON.stringify(file));
    if (!parsed.ok) throw new Error('parse');
    await io.applyImport(parsed.data, 'merge');
    const tabs = await shelf.stashedTabsItem.getValue();
    expect(tabs.map((t) => [t.id, t.pinned])).toEqual([['theirs', true], ['mine', true]]);
  });

  it('a file from a newer version is refused rather than half-read', async () => {
    const { io, backup } = await modules();
    const r = io.parseBackupFile(JSON.stringify({ app: 'tabivore', version: backup.BACKUP_VERSION + 1, data: { sites: [] } }));
    expect(r).toEqual({ ok: false, reason: 'version' });
  });
});
