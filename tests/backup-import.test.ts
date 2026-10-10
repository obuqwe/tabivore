import { describe, expect, it } from 'vitest';
import { IMPORT_LIMITS, cleanSettings, mergeBackup, parseBackup, type BackupData } from '../src/lib/backup';
import { THRESHOLD_MAX, THRESHOLD_MIN } from '../src/lib/limits';

const DEFAULTS = { language: 'auto', theme: 'auto', timeFormat: 'auto', enabled: true, threshold: 180, excludedHosts: [] as string[], autoArchiveAfterHours: 12 };
const NOW = 1_700_000_000_000;

const parse = (data: Record<string, unknown>, now = NOW) => {
  const r = parseBackup(JSON.stringify({ app: 'tabivore', version: 2, data }), DEFAULTS, now);
  if (!r.ok) throw new Error(`not ok: ${r.reason}`);
  return r.data;
};

describe('import: ids', () => {
  it('replaces repeated ids, and ids that would break drag data', () => {
    const d = parse({
      stashedTabs: [
        { id: 'same', url: 'https://a.test/', title: 'A' },
        { id: 'same', url: 'https://b.test/', title: 'B' },
        { id: 'bad\nid', url: 'https://c.test/', title: 'C' },
        { id: 'x'.repeat(65), url: 'https://d.test/', title: 'D' },
        { id: '3f2b8c1e-5a7d-4e61-9b0f-1c2d3e4f5a6b', url: 'https://e.test/', title: 'E' },
      ],
      stashedGroups: [
        { id: 'g', title: 'one', tabs: [{ url: 'https://1.test/' }] },
        { id: 'g', title: 'two', tabs: [{ url: 'https://2.test/' }] },
      ],
      sites: [
        { id: 's', url: 'https://s1.test/' },
        { id: 's', url: 'https://s2.test/' },
      ],
    });
    const ids = d.stashedTabs.map((t) => t.id);
    expect(new Set(ids).size).toBe(5);
    expect(ids[0]).toBe('same');
    for (const id of ids.slice(1, 4)) expect(id).not.toMatch(/\n/);
    expect(ids[3]).not.toBe('x'.repeat(65));
    expect(ids[4]).toBe('3f2b8c1e-5a7d-4e61-9b0f-1c2d3e4f5a6b');
    expect(new Set(d.stashedGroups.map((g) => g.id)).size).toBe(2);
    expect(new Set(d.sites.map((s) => s.id)).size).toBe(2);
  });
});

describe('import: repeated addresses', () => {
  it('folds tabs of one address into one: notes added, pinned if any', () => {
    const d = parse({
      stashedTabs: [
        { id: 'a', url: 'https://a.test/', title: 'A', annotations: [{ note: 'one' }] },
        { id: 'b', url: 'https://a.test/', title: 'A again', pinned: true, annotations: [{ note: 'one' }, { quote: 'q' }] },
        { id: 'c', url: 'https://c.test/', title: 'C' },
      ],
      sites: [
        { id: 's1', url: 'github.com', title: 'GH' },
        { id: 's2', url: 'https://github.com/', title: 'GH 2' },
      ],
    });
    expect(d.stashedTabs).toHaveLength(2);
    expect(d.stashedTabs[0]).toMatchObject({ id: 'a', title: 'A', pinned: true, annotations: [{ note: 'one' }, { quote: 'q' }] });
    expect(d.sites).toEqual([{ id: 's1', url: 'https://github.com/', title: 'GH' }]);
  });

  it('a manual copy makes the folded entry manual', () => {
    const d = parse({
      stashedTabs: [
        { id: 'a', url: 'https://a.test/', title: 'A', source: 'auto' },
        { id: 'b', url: 'https://a.test/', title: 'A', annotations: [{ note: 'mine' }] },
      ],
    });
    expect(d.stashedTabs).toHaveLength(1);
    expect(d.stashedTabs[0]!.source).toBeUndefined();
  });
});

describe('import: sizes and dates', () => {
  it('cuts titles and addresses and group titles', () => {
    const d = parse({
      stashedTabs: [{ url: `https://a.test/${'x'.repeat(5000)}`, title: 'T'.repeat(900) }],
      stashedGroups: [{ title: 'G'.repeat(900), tabs: [{ url: 'https://g.test/', title: 'L'.repeat(900) }] }],
    });
    expect(d.stashedTabs[0]!.url.length).toBe(IMPORT_LIMITS.url);
    expect(d.stashedTabs[0]!.title.length).toBe(IMPORT_LIMITS.title);
    expect(d.stashedGroups[0]!.title.length).toBe(IMPORT_LIMITS.title);
    expect(d.stashedGroups[0]!.tabs[0]!.title.length).toBe(IMPORT_LIMITS.title);
  });

  it('keeps a date at most a day ahead, else uses now', () => {
    const d = parse({
      stashedTabs: [
        { url: 'https://a.test/', savedAt: NOW - 5000 },
        { url: 'https://b.test/', savedAt: NOW + 3600_000 },
        { url: 'https://c.test/', savedAt: NOW + 3 * 86_400_000 },
        { url: 'https://d.test/', savedAt: 32503680000000 },
        { url: 'https://e.test/', savedAt: Number.MAX_SAFE_INTEGER },
        { url: 'https://f.test/', savedAt: 'x' },
      ],
    });
    expect(d.stashedTabs.map((t) => t.savedAt)).toEqual([NOW - 5000, NOW + 3600_000, NOW, NOW, NOW, NOW]);
  });

  it('caps the number of entries', () => {
    const many = (n: number, f: (i: number) => unknown) => Array.from({ length: n }, (_, i) => f(i));
    const d = parse({
      stashedTabs: many(IMPORT_LIMITS.tabs + 50, (i) => ({ url: `https://t${i}.test/` })),
      stashedGroups: many(IMPORT_LIMITS.groups + 50, (i) => ({ tabs: [{ url: `https://g${i}.test/` }] })),
      sites: many(IMPORT_LIMITS.sites + 50, (i) => ({ url: `https://s${i}.test/` })),
    });
    expect(d.stashedTabs).toHaveLength(IMPORT_LIMITS.tabs);
    expect(d.stashedGroups).toHaveLength(IMPORT_LIMITS.groups);
    expect(d.sites).toHaveLength(IMPORT_LIMITS.sites);
  });
});

describe('import: settings ranges', () => {
  it('clamps the threshold to the slider', () => {
    expect(cleanSettings({ threshold: 99999 }, DEFAULTS)).toEqual({ threshold: THRESHOLD_MAX });
    expect(cleanSettings({ threshold: 5 }, DEFAULTS)).toEqual({ threshold: THRESHOLD_MIN });
    expect(cleanSettings({ threshold: 250 }, DEFAULTS)).toEqual({ threshold: 250 });
    expect(THRESHOLD_MIN).toBe(60);
    expect(THRESHOLD_MAX).toBe(500);
  });

  it('takes the nearest archive delay the page offers', () => {
    expect(cleanSettings({ autoArchiveAfterHours: 5 }, DEFAULTS)).toEqual({ autoArchiveAfterHours: 6 });
    expect(cleanSettings({ autoArchiveAfterHours: 1000000 }, DEFAULTS)).toEqual({ autoArchiveAfterHours: 168 });
    expect(cleanSettings({ autoArchiveAfterHours: 0.1 }, DEFAULTS)).toEqual({ autoArchiveAfterHours: 1 });
    expect(cleanSettings({ autoArchiveAfterHours: 72 }, DEFAULTS)).toEqual({ autoArchiveAfterHours: 72 });
  });

  it('normalizes excluded hosts', () => {
    const out = cleanSettings({ excludedHosts: [' Example.COM ', 'https://News.Example.org/path?q=1', 'example.com', 'localhost:3000', '   ', 5, 'http://'] }, DEFAULTS);
    expect(out.excludedHosts).toEqual(['example.com', 'news.example.org', 'localhost']);
  });

  it('takes the languages from the ones we ship', () => {
    for (const language of ['auto', 'en', 'ru', 'es', 'fr', 'zh_CN', 'ja']) expect(cleanSettings({ language }, DEFAULTS)).toEqual({ language });
    expect(cleanSettings({ language: 'de' }, DEFAULTS)).toEqual({});
  });
});

describe('merging a file into what you have', () => {
  const base = (over: Partial<BackupData> = {}): BackupData => ({ sites: [], stashedTabs: [], stashedGroups: [], dismissedSuggestions: [], settings: {}, ...over });
  const t = (id: string, url: string, over = {}) => ({ id, url, title: id, savedAt: 1, ...over });

  it('adds the file notes and pin to a page you already have', () => {
    const mine = base({ stashedTabs: [t('m', 'https://a.test/', { annotations: [{ note: 'mine' }] })] });
    const file = base({ stashedTabs: [t('f', 'https://a.test/', { annotations: [{ note: 'theirs' }, { quote: 'q' }], pinned: true })] });
    const merged = mergeBackup(mine, file);
    expect(merged.stashedTabs).toHaveLength(1);
    expect(merged.stashedTabs[0]).toMatchObject({ id: 'm', pinned: true, annotations: [{ note: 'mine' }, { note: 'theirs' }, { quote: 'q' }] });
    expect(mergeBackup(merged, file)).toEqual(merged); // again: nothing changes
  });

  it('does not reorder your shelf; the new ones go on top, newest first', () => {
    const mine = base({
      stashedTabs: [t('old1', 'https://1.test/', { savedAt: 10 }), t('new1', 'https://2.test/', { savedAt: 500 }), t('mid', 'https://3.test/', { savedAt: 100 })],
      stashedGroups: [
        { id: 'g1', title: 'g1', color: 'red', tabs: [{ url: 'https://x/', title: 'x' }], savedAt: 1 },
        { id: 'g2', title: 'g2', color: 'red', tabs: [{ url: 'https://y/', title: 'y' }], savedAt: 900 },
      ],
    });
    const file = base({
      stashedTabs: [t('f1', 'https://f1.test/', { savedAt: 20 }), t('f2', 'https://f2.test/', { savedAt: 700 })],
      stashedGroups: [
        { id: 'gx', title: 'gx', color: 'red', tabs: [{ url: 'https://z/', title: 'z' }], savedAt: 5 },
        { id: 'gy', title: 'gy', color: 'red', tabs: [{ url: 'https://w/', title: 'w' }], savedAt: 50 },
      ],
    });
    const merged = mergeBackup(mine, file);
    expect(merged.stashedTabs.map((x) => x.id)).toEqual(['f2', 'f1', 'old1', 'new1', 'mid']);
    expect(merged.stashedGroups.map((x) => x.id)).toEqual(['gy', 'gx', 'g1', 'g2']);
  });

  it('does not duplicate a group that has the same links under another id', () => {
    const links = [{ url: 'https://a/', title: 'a' }, { url: 'https://b/', title: 'b' }];
    const mine = base({ stashedGroups: [{ id: 'mine', title: 'Work', color: 'red', tabs: links, savedAt: 1 }] });
    const file = base({
      stashedGroups: [
        { id: 'theirs', title: 'Other name', color: 'blue', tabs: [links[1]!, links[0]!], savedAt: 2 },
        { id: 'mine', title: 'Different group, same id', color: 'blue', tabs: [{ url: 'https://c/', title: 'c' }], savedAt: 3 },
      ],
    });
    const merged = mergeBackup(mine, file);
    expect(merged.stashedGroups).toHaveLength(2);
    expect(merged.stashedGroups[1]!.id).toBe('mine');
    expect(merged.stashedGroups[0]!.id).not.toBe('mine'); // a collision on the id gets a new one, nothing is lost
    expect(merged.stashedGroups[0]!.title).toBe('Different group, same id');
  });

  it('keeps a tab whose id collides with another address of yours', () => {
    const merged = mergeBackup(base({ stashedTabs: [t('x', 'https://a.test/')] }), base({ stashedTabs: [t('x', 'https://b.test/')] }));
    expect(merged.stashedTabs.map((x) => x.url).sort()).toEqual(['https://a.test/', 'https://b.test/']);
    expect(new Set(merged.stashedTabs.map((x) => x.id)).size).toBe(2);
  });
});
