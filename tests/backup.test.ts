import { describe, expect, it } from 'vitest';
import { backupFileName, buildBackup, cleanSettings, countOf, mergeBackup, parseBackup, type BackupData } from '../src/lib/backup';

const DEFAULTS = { language: 'auto', theme: 'auto', timeFormat: 'auto', enabled: true, threshold: 180, excludedHosts: [] as string[], autoArchiveAfterHours: 12 };

const data = (over: Partial<BackupData> = {}): BackupData => ({
  sites: [{ id: 's1', title: 'GitHub', url: 'https://github.com/' }],
  stashedTabs: [
    { id: 't1', url: 'https://a.example/', title: 'A', savedAt: 2000, annotations: [{ quote: 'q', note: 'why' }, { quote: 'q2' }] },
    { id: 't2', url: 'https://b.example/', title: 'B', savedAt: 1000, source: 'auto' },
  ],
  stashedGroups: [{ id: 'g1', title: 'Работа', color: 'red', tabs: [{ url: 'https://w.example/', title: 'W' }], savedAt: 3000 }],
  dismissedSuggestions: ['x.com'],
  settings: { language: 'ru', enabled: false },
  ...over,
});

const roundTrip = (d: BackupData) => parseBackup(JSON.stringify(buildBackup(d)), DEFAULTS);

describe('backup file', () => {
  it('survives export and import unchanged', () => {
    const result = roundTrip(data());
    expect(result).toEqual({ ok: true, data: data() });
  });

  it('still reads files made before the rename', () => {
    const old = { ...buildBackup(data()), app: 'arc-back' };
    expect(parseBackup(JSON.stringify(old), DEFAULTS)).toEqual({ ok: true, data: data() });
  });

  it('keeps pins and reads files without them', () => {
    const pinned = data({
      stashedTabs: [{ id: 't1', url: 'https://a.example/', title: 'A', savedAt: 1, pinned: true }],
      stashedGroups: [{ id: 'g1', title: 'W', color: 'red', tabs: [{ url: 'https://w.example/', title: 'W' }], savedAt: 3, pinned: true }],
    });
    expect(roundTrip(pinned)).toEqual({ ok: true, data: pinned });
    const raw = buildBackup(data());
    (raw.data.stashedTabs[0] as unknown as Record<string, unknown>).pinned = 'yes';
    const result = parseBackup(JSON.stringify(raw), DEFAULTS);
    expect(result.ok && 'pinned' in result.data.stashedTabs[0]!).toBe(false);
  });

  it('is named by date', () => {
    expect(backupFileName(new Date(2026, 9, 5))).toBe('tabivore-2026-10-05.json');
  });

  it('rejects what is not a backup', () => {
    for (const text of ['', 'not json', '[]', '{}', '{"app":"other","version":1,"data":{}}', '{"app":"tabivore","version":1}']) {
      expect(parseBackup(text, DEFAULTS), text).toEqual({ ok: false, reason: 'format' });
    }
  });

  it('refuses a newer format, and an empty one', () => {
    expect(parseBackup('{"app":"tabivore","version":99,"data":{}}', DEFAULTS)).toEqual({ ok: false, reason: 'version' });
    expect(roundTrip(data({ sites: [], stashedTabs: [], stashedGroups: [], settings: {} }))).toEqual({ ok: false, reason: 'empty' });
  });

  it('drops broken entries and fixes what can be fixed', () => {
    const raw = {
      app: 'tabivore',
      version: 1,
      data: {
        sites: [{ id: 'a', url: 'github.com', title: '' }, { url: 'javascript:alert(1)', title: 'bad' }, 'str', null],
        stashedTabs: [
          { url: 'chrome://settings', title: 'no' },
          { url: 'https://ok.example/', title: 'OK', savedAt: 'yesterday', note: '  ' },
          { url: 'https://long.example/', title: 'L', note: 'x'.repeat(9000) },
        ],
        stashedGroups: [
          { id: 'e', title: 'empty', color: 'red', tabs: [] },
          { id: 'c', title: 'C', color: 'magenta', tabs: [{ url: 'https://c.example/' }, { url: 'about:blank' }] },
        ],
        dismissedSuggestions: ['a.com', 5],
      },
    };
    const result = parseBackup(JSON.stringify(raw), DEFAULTS, 777);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.sites).toEqual([{ id: 'a', url: 'https://github.com/', title: 'https://github.com/' }]);
    expect(result.data.stashedTabs.map((t) => [t.url, t.savedAt, t.annotations?.[0]?.note?.length])).toEqual([
      ['https://ok.example/', 777, undefined],
      ['https://long.example/', 777, 5000],
    ]);
    expect(result.data.stashedTabs.every((t) => t.id.length > 0)).toBe(true);
    expect(result.data.stashedGroups).toEqual([{ id: 'c', title: 'C', color: 'grey', tabs: [{ url: 'https://c.example/', title: 'https://c.example/' }], savedAt: 777 }]);
    expect(result.data.dismissedSuggestions).toEqual(['a.com']);
  });

  it('reads the one quote and note of a version 1 file as one annotation', () => {
    const raw = { app: 'tabivore', version: 1, data: { stashedTabs: [{ url: 'https://a.example/', title: 'A', quote: 'q', note: 'n' }, { url: 'https://b.example/', title: 'B', quote: 'only' }] } };
    const result = parseBackup(JSON.stringify(raw), DEFAULTS, 5);
    expect(result.ok && result.data.stashedTabs.map((t) => t.annotations)).toEqual([[{ quote: 'q', note: 'n' }], [{ quote: 'only' }]]);
  });

  it('cleans the annotations of a version 2 file', () => {
    const raw = { app: 'tabivore', version: 2, data: { stashedTabs: [{ url: 'https://a.example/', title: 'A', annotations: [{ quote: ' q ', note: '' }, {}, 'x', { note: 'n' }] }] } };
    const result = parseBackup(JSON.stringify(raw), DEFAULTS, 5);
    expect(result.ok && result.data.stashedTabs[0]!.annotations).toEqual([{ quote: 'q' }, { note: 'n' }]);
  });

  it('keeps only known settings of the right type', () => {
    expect(
      cleanSettings({ language: 'de', theme: 'dark', timeFormat: '12h', enabled: 'yes', threshold: -5, excludedHosts: ['a.com', 3, ' '], evil: true, autoArchiveAfterHours: 24 }, DEFAULTS),
    ).toEqual({ theme: 'dark', timeFormat: '12h', excludedHosts: ['a.com'], autoArchiveAfterHours: 24 });
    expect(cleanSettings('x', DEFAULTS)).toEqual({});
  });

  it('keeps a theme that is a system one or a palette that exists, and drops the rest', () => {
    expect(cleanSettings({ theme: 'nord' }, DEFAULTS)).toEqual({ theme: 'nord' });
    expect(cleanSettings({ theme: 'nord-light' }, DEFAULTS)).toEqual({ theme: 'nord-light' });
    expect(cleanSettings({ theme: 'light' }, DEFAULTS)).toEqual({ theme: 'light' });
    expect(cleanSettings({ theme: 'removed-palette' }, DEFAULTS)).toEqual({});
    expect(cleanSettings({ theme: 7 }, DEFAULTS)).toEqual({});
    expect(cleanSettings({ theme: '__proto__' }, DEFAULTS)).toEqual({});
  });

  it('keeps the shelf size only when it is one of the three', () => {
    const withDensity = { shelfDensity: 'standard' };
    expect(cleanSettings({ shelfDensity: 'detailed' }, withDensity)).toEqual({ shelfDensity: 'detailed' });
    expect(cleanSettings({ shelfDensity: 'huge' }, withDensity)).toEqual({});
    expect(cleanSettings({ shelfDensity: 2 }, withDensity)).toEqual({});
  });

  it('counts what it holds', () => {
    expect(countOf(data())).toEqual({ sites: 1, tabs: 2, groups: 1 });
  });
});

describe('adding a file to what you have', () => {
  const mine = data({
    sites: [{ id: 'm1', title: 'Mine', url: 'https://mine.example/' }],
    stashedTabs: [{ id: 'mt', url: 'https://a.example/', title: 'A (mine)', savedAt: 500 }],
    stashedGroups: [],
    dismissedSuggestions: ['y.com'],
    settings: { language: 'en' },
  });

  it('adds only what is new, newest first, and keeps your settings', () => {
    const merged = mergeBackup(mine, data());
    expect(merged.sites.map((s) => s.id)).toEqual(['m1', 's1']);
    // a.example is already yours (same address), b.example is new
    expect(merged.stashedTabs.map((t) => [t.id, t.title])).toEqual([['t2', 'B'], ['mt', 'A (mine)']]);
    expect(merged.stashedGroups.map((g) => g.id)).toEqual(['g1']);
    expect(merged.dismissedSuggestions).toEqual(['y.com', 'x.com']);
    expect(merged.settings).toEqual({ language: 'en' });
  });

  it('is idempotent: adding the same file twice changes nothing', () => {
    const once = mergeBackup(mine, data());
    expect(mergeBackup(once, data())).toEqual(once);
  });

  it('does not touch the lists it was given', () => {
    const copy = structuredClone(mine);
    mergeBackup(mine, data());
    expect(mine).toEqual(copy);
  });
});
