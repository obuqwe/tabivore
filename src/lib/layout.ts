/** Which blocks the new tab page shows and where. No browser APIs here, so it can be unit-tested as it is. */

export const BLOCK_IDS = ['sites', 'groups', 'tabs', 'bookmarks'] as const;

export type BlockId = (typeof BLOCK_IDS)[number];

export type ColumnCount = 1 | 2 | 3;

export const COLUMN_COUNTS: readonly ColumnCount[] = [1, 2, 3];

/** 'top' is a full-width row above the columns; a number is a column. */
export type Place = 'top' | 1 | 2 | 3;

export interface BlockLayout {
  id: BlockId;
  place: Place;
  hidden: boolean;
}

export interface Layout {
  columns: ColumnCount;
  blocks: BlockLayout[];
}

export const DEFAULT_LAYOUT: Layout = {
  columns: 2,
  blocks: [
    { id: 'sites', place: 'top', hidden: false },
    { id: 'groups', place: 1, hidden: false },
    { id: 'tabs', place: 1, hidden: false },
    { id: 'bookmarks', place: 2, hidden: false },
  ],
};

const copyBlock = (block: BlockLayout): BlockLayout => ({ ...block });

const copyLayout = (layout: Layout): Layout => ({ columns: layout.columns, blocks: layout.blocks.map(copyBlock) });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A place that fits `columns`: a number above the column count is clamped to it. */
const fitPlace = (place: Place, columns: ColumnCount): Place => (place === 'top' ? 'top' : (Math.min(place, columns) as ColumnCount));

/** Where a block is shown: a place above the column count counts as the last column. */
export function effectivePlace(layout: Layout, block: BlockLayout): Place {
  return fitPlace(block.place, layout.columns);
}

/** The visible blocks at `place`, in array order. */
export function blocksAt(layout: Layout, place: Place): BlockLayout[] {
  return layout.blocks.filter((block) => !block.hidden && effectivePlace(layout, block) === place);
}

export function visibleCount(layout: Layout): number {
  return layout.blocks.filter((block) => !block.hidden).length;
}

/** Anything that is not a valid layout (a hand-edited file, an old version) becomes the default one. */
export function cleanLayout(value: unknown): Layout {
  if (!isRecord(value)) return copyLayout(DEFAULT_LAYOUT);
  const columns: ColumnCount = (COLUMN_COUNTS as readonly unknown[]).includes(value.columns) ? (value.columns as ColumnCount) : 2;
  const items: unknown[] = Array.isArray(value.blocks) ? value.blocks : [];
  const blocks: BlockLayout[] = [];
  const seen = new Set<BlockId>();
  const add = (id: BlockId, place: unknown, hidden: unknown, fallback: BlockLayout) => {
    const valid = place === 'top' || place === 1 || place === 2 || place === 3;
    seen.add(id);
    blocks.push({ id, place: fitPlace(valid ? (place as Place) : fallback.place, columns), hidden: hidden === true });
  };
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = BLOCK_IDS.find((known) => known === item.id);
    if (!id || seen.has(id)) continue;
    const fallback = DEFAULT_LAYOUT.blocks.find((block) => block.id === id)!;
    add(id, item.place, item.hidden, fallback);
  }
  for (const fallback of DEFAULT_LAYOUT.blocks) {
    if (!seen.has(fallback.id)) add(fallback.id, fallback.place, fallback.hidden, fallback);
  }
  return { columns, blocks };
}

export function setColumns(layout: Layout, columns: ColumnCount): Layout {
  return { columns, blocks: layout.blocks.map((block) => ({ ...block, place: fitPlace(block.place, columns) })) };
}

export function toggleBlock(layout: Layout, id: BlockId, hidden: boolean): Layout {
  return { columns: layout.columns, blocks: layout.blocks.map((block) => (block.id === id ? { ...block, hidden } : copyBlock(block))) };
}

/** Moves the block to the end of the blocks at its new place, in array order. */
export function placeBlock(layout: Layout, id: BlockId, place: Place): Layout {
  const block = layout.blocks.find((item) => item.id === id);
  if (!block) return copyLayout(layout);
  const moved: BlockLayout = { ...block, place: fitPlace(place, layout.columns) };
  const others = layout.blocks.filter((item) => item.id !== id).map(copyBlock);
  const target = effectivePlace(layout, moved);
  // After the last block at the target place; at the end when that place is empty.
  let at = others.length;
  others.forEach((item, i) => {
    if (effectivePlace(layout, item) === target) at = i + 1;
  });
  others.splice(at, 0, moved);
  return { columns: layout.columns, blocks: others };
}

/** Swaps the block with the nearest neighbour in the array that has the same effective place; no-op at the edge. */
export function moveBlock(layout: Layout, id: BlockId, direction: -1 | 1): Layout {
  const index = layout.blocks.findIndex((block) => block.id === id);
  if (index < 0) return copyLayout(layout);
  const place = effectivePlace(layout, layout.blocks[index]!);
  let other = index + direction;
  while (other >= 0 && other < layout.blocks.length && effectivePlace(layout, layout.blocks[other]!) !== place) other += direction;
  const blocks = layout.blocks.map(copyBlock);
  if (other < 0 || other >= blocks.length) return { columns: layout.columns, blocks };
  [blocks[index], blocks[other]] = [blocks[other]!, blocks[index]!];
  return { columns: layout.columns, blocks };
}
