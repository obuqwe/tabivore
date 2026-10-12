import { describe, expect, it } from 'vitest';
import {
  BLOCK_IDS,
  DEFAULT_LAYOUT,
  blocksAt,
  cleanLayout,
  effectivePlace,
  moveBlock,
  placeBlock,
  setColumns,
  toggleBlock,
  visibleCount,
  type BlockId,
  type Layout,
} from '../src/lib/layout';

const ids = (layout: Layout, place: Parameters<typeof blocksAt>[1]) => blocksAt(layout, place).map((b) => b.id);
const order = (layout: Layout): BlockId[] => layout.blocks.map((b) => b.id);
const clone = (layout: Layout): Layout => JSON.parse(JSON.stringify(layout));

describe('layout: default', () => {
  it('has two columns, sites on top, the rest in the order of the page', () => {
    expect(BLOCK_IDS).toEqual(['sites', 'groups', 'tabs', 'bookmarks']);
    expect(DEFAULT_LAYOUT.columns).toBe(2);
    expect(DEFAULT_LAYOUT.blocks).toEqual([
      { id: 'sites', place: 'top', hidden: false },
      { id: 'groups', place: 1, hidden: false },
      { id: 'tabs', place: 1, hidden: false },
      { id: 'bookmarks', place: 2, hidden: false },
    ]);
    expect(cleanLayout(DEFAULT_LAYOUT)).toEqual(DEFAULT_LAYOUT);
  });
});

describe('layout: garbage input', () => {
  it('gives a copy of the default for anything that is not an object', () => {
    for (const value of [undefined, null, 'x', 3, true, [], {}, [DEFAULT_LAYOUT]]) {
      const out = cleanLayout(value);
      expect(out, String(value)).toEqual(DEFAULT_LAYOUT);
      expect(out).not.toBe(DEFAULT_LAYOUT);
      expect(out.blocks).not.toBe(DEFAULT_LAYOUT.blocks);
    }
  });

  it('a fresh copy each time, so the shared default is never touched', () => {
    const a = cleanLayout(undefined);
    a.blocks[0]!.hidden = true;
    expect(DEFAULT_LAYOUT.blocks[0]!.hidden).toBe(false);
    expect(cleanLayout(undefined).blocks[0]!.hidden).toBe(false);
  });

  it('reads a non-boolean hidden as false and a bad place as the default place', () => {
    const out = cleanLayout({
      columns: 2,
      blocks: [
        { id: 'tabs', place: 'left', hidden: 'yes' },
        { id: 'bookmarks', place: 1.5, hidden: 1 },
        { id: 'groups', place: 'top', hidden: true },
      ],
    });
    expect(out.blocks.find((b) => b.id === 'tabs')).toEqual({ id: 'tabs', place: 1, hidden: false });
    expect(out.blocks.find((b) => b.id === 'bookmarks')).toEqual({ id: 'bookmarks', place: 2, hidden: false });
    expect(out.blocks.find((b) => b.id === 'groups')).toEqual({ id: 'groups', place: 'top', hidden: true });
  });
});

describe('layout: block ids', () => {
  it('drops unknown ids, non-object entries and repeats, and keeps the order of the rest', () => {
    const out = cleanLayout({
      columns: 3,
      blocks: [
        null,
        'tabs',
        { id: 'nope', place: 1 },
        { id: 'tabs', place: 3 },
        { id: 'sites', place: 'top' },
        { id: 'tabs', place: 2, hidden: true },
        { id: '__proto__', place: 1 },
      ],
    });
    expect(order(out)).toEqual(['tabs', 'sites', 'groups', 'bookmarks']);
    expect(out.blocks[0]).toEqual({ id: 'tabs', place: 3, hidden: false });
  });

  it('appends every missing id in default order with its default place and hidden', () => {
    const out = cleanLayout({ columns: 2, blocks: [{ id: 'bookmarks', place: 1, hidden: true }] });
    expect(out.blocks).toEqual([
      { id: 'bookmarks', place: 1, hidden: true },
      { id: 'sites', place: 'top', hidden: false },
      { id: 'groups', place: 1, hidden: false },
      { id: 'tabs', place: 1, hidden: false },
    ]);
  });
});

describe('layout: columns', () => {
  it('reads anything but 1, 2 or 3 as two columns', () => {
    for (const columns of [undefined, 0, 4, 2.5, '3', null, NaN]) {
      expect(cleanLayout({ columns, blocks: [] }).columns, String(columns)).toBe(2);
    }
    expect(cleanLayout({ columns: 1, blocks: [] }).columns).toBe(1);
    expect(cleanLayout({ columns: 3, blocks: [] }).columns).toBe(3);
  });

  it('clamps a stored place above the column count to the last column', () => {
    const out = cleanLayout({ columns: 2, blocks: [{ id: 'sites', place: 3 }] });
    expect(out.blocks[0]!.place).toBe(2);
    expect(effectivePlace(out, out.blocks[0]!)).toBe(2);
  });

  it('keeps the blocks in their places when columns go down, and back up', () => {
    const one = setColumns(DEFAULT_LAYOUT, 1);
    expect(one.columns).toBe(1);
    expect(one.blocks.find((b) => b.id === 'bookmarks')!.place).toBe(1);
    expect(ids(one, 1)).toEqual(['groups', 'tabs', 'bookmarks']);
    expect(ids(one, 2)).toEqual([]);
    expect(setColumns(one, 3).blocks.find((b) => b.id === 'bookmarks')!.place).toBe(1);
  });
});

describe('layout: visibility and places', () => {
  it('blocksAt ignores hidden blocks and keeps array order', () => {
    const layout = toggleBlock(DEFAULT_LAYOUT, 'groups', true);
    expect(ids(layout, 1)).toEqual(['tabs']);
    expect(ids(layout, 'top')).toEqual(['sites']);
    expect(visibleCount(layout)).toBe(3);
    expect(visibleCount(toggleBlock(layout, 'groups', false))).toBe(4);
  });

  it('toggleBlock returns a new object and leaves the input alone', () => {
    const before = clone(DEFAULT_LAYOUT);
    const out = toggleBlock(DEFAULT_LAYOUT, 'tabs', true);
    expect(out).not.toBe(DEFAULT_LAYOUT);
    expect(DEFAULT_LAYOUT).toEqual(before);
  });
});

describe('layout: placeBlock', () => {
  it('moves a block to the end of the blocks at its place', () => {
    const out = placeBlock(DEFAULT_LAYOUT, 'sites', 1);
    expect(ids(out, 1)).toEqual(['groups', 'tabs', 'sites']);
    expect(ids(out, 'top')).toEqual([]);
    expect(order(out)).toEqual(['groups', 'tabs', 'sites', 'bookmarks']);
  });

  it('puts a block at the end of an empty place in the array', () => {
    const out = placeBlock(DEFAULT_LAYOUT, 'groups', 'top');
    expect(ids(out, 'top')).toEqual(['sites', 'groups']);
    expect(order(out)).toEqual(['sites', 'groups', 'tabs', 'bookmarks']);
  });

  it('clamps a place above the column count', () => {
    const out = placeBlock(DEFAULT_LAYOUT, 'sites', 3);
    expect(out.blocks.find((b) => b.id === 'sites')!.place).toBe(2);
    expect(ids(out, 2)).toEqual(['bookmarks', 'sites']);
  });

  it('does not mutate its input', () => {
    const before = clone(DEFAULT_LAYOUT);
    placeBlock(DEFAULT_LAYOUT, 'tabs', 2);
    expect(DEFAULT_LAYOUT).toEqual(before);
  });
});

describe('layout: moveBlock', () => {
  it('swaps with the nearest block at the same place only', () => {
    // groups and tabs share column 1; sites is alone on top, bookmarks is in column 2.
    const down = moveBlock(DEFAULT_LAYOUT, 'groups', 1);
    expect(order(down)).toEqual(['sites', 'tabs', 'groups', 'bookmarks']);
    expect(ids(down, 1)).toEqual(['tabs', 'groups']);
    const up = moveBlock(DEFAULT_LAYOUT, 'tabs', -1);
    expect(order(up)).toEqual(['sites', 'tabs', 'groups', 'bookmarks']);
  });

  it('skips blocks at other places when looking for a neighbour', () => {
    const layout: Layout = {
      columns: 2,
      blocks: [
        { id: 'groups', place: 1, hidden: false },
        { id: 'sites', place: 'top', hidden: false },
        { id: 'tabs', place: 1, hidden: false },
        { id: 'bookmarks', place: 2, hidden: false },
      ],
    };
    const out = moveBlock(layout, 'tabs', -1);
    expect(order(out)).toEqual(['tabs', 'sites', 'groups', 'bookmarks']);
  });

  it('is a no-op at the edge of its place', () => {
    expect(moveBlock(DEFAULT_LAYOUT, 'groups', -1)).toEqual(DEFAULT_LAYOUT);
    expect(moveBlock(DEFAULT_LAYOUT, 'tabs', 1)).toEqual(DEFAULT_LAYOUT);
    expect(moveBlock(DEFAULT_LAYOUT, 'sites', 1)).toEqual(DEFAULT_LAYOUT);
    expect(moveBlock(DEFAULT_LAYOUT, 'bookmarks', -1)).toEqual(DEFAULT_LAYOUT);
    expect(moveBlock(DEFAULT_LAYOUT, 'bookmarks', -1)).not.toBe(DEFAULT_LAYOUT);
  });

  it('does not mutate its input', () => {
    const before = clone(DEFAULT_LAYOUT);
    moveBlock(DEFAULT_LAYOUT, 'groups', 1);
    setColumns(DEFAULT_LAYOUT, 1);
    toggleBlock(DEFAULT_LAYOUT, 'sites', true);
    expect(DEFAULT_LAYOUT).toEqual(before);
  });
});
