import { describe, expect, it } from 'vitest';
import { buildBackup, cleanSettings, parseBackup, type BackupData } from '../src/lib/backup';
import { DEFAULT_LAYOUT, toggleBlock, type Layout } from '../src/lib/layout';

const DEFAULTS = { language: 'auto', theme: 'auto', timeFormat: 'auto', enabled: true, threshold: 180, layout: DEFAULT_LAYOUT };

describe('backup: layout setting', () => {
  it('turns a garbage layout into a valid one', () => {
    for (const layout of [null, 'x', [], { columns: 9, blocks: 'no' }, { blocks: [{ id: 'nope' }] }]) {
      const out = cleanSettings({ layout }, DEFAULTS).layout as Layout;
      expect(out.columns, JSON.stringify(layout)).toBeGreaterThanOrEqual(1);
      expect(out.blocks.map((b) => b.id).sort()).toEqual(['bookmarks', 'groups', 'sites', 'tabs']);
    }
    expect(cleanSettings({ layout: 'x' }, DEFAULTS).layout).toEqual(DEFAULT_LAYOUT);
  });

  it('keeps a valid layout through export and import', () => {
    const layout = toggleBlock({ columns: 3, blocks: DEFAULT_LAYOUT.blocks.map((b) => ({ ...b })) }, 'tabs', true);
    const data: BackupData = { sites: [], stashedTabs: [], stashedGroups: [], dismissedSuggestions: [], settings: { layout } };
    const result = parseBackup(JSON.stringify(buildBackup(data)), DEFAULTS, 1);
    expect(result).toEqual({ ok: true, data: { ...data, settings: { layout } } });
  });
});
