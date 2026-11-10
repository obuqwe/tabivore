import { describe, expect, it } from 'vitest';
import {
  addStashedTab,
  autoArchivedIds,
  canStepInPart,
  insertAnnotation,
  moveBeforeInPart,
  moveTabToGroup,
  pinnedFirst,
  removeMany,
  restoreRemoved,
  setPinned,
  stepInPart,
  tabAddressTaken,
  undoMoveToGroup,
  type StashedGroup,
  type StashedTab,
} from '../src/lib/shelf';

const tab = (id: string, extra: Partial<StashedTab> = {}): StashedTab => ({ id, url: `https://${id}.example/`, title: id, savedAt: 1, ...extra });
const ids = (list: Array<{ id: string }>) => list.map((x) => x.id);
const group = (id: string, urls: string[]): StashedGroup => ({ id, title: id, color: 'blue', savedAt: 1, tabs: urls.map((url) => ({ url, title: url })) });

describe('pinning', () => {
  it('shows pinned items first and keeps the order inside both parts', () => {
    const list = [tab('a'), tab('b', { pinned: true }), tab('c'), tab('d', { pinned: true })];
    expect(ids(pinnedFirst(list))).toEqual(['b', 'd', 'a', 'c']);
  });

  it('treats data without the field (old data) as unpinned', () => {
    expect(ids(pinnedFirst([tab('a'), tab('b')]))).toEqual(['a', 'b']);
  });

  it('pins and unpins, dropping the field when unpinned, and returns the same list when nothing changes', () => {
    const list = [tab('a'), tab('b')];
    const pinned = setPinned(list, 'b', true);
    expect(pinned[1]!.pinned).toBe(true);
    const back = setPinned(pinned, 'b', false);
    expect('pinned' in back[1]!).toBe(false);
    expect(setPinned(list, 'b', false)).toBe(list);
    expect(setPinned(list, 'zzz', true)).toBe(list);
  });

  it('keeps the pin when a pinned page is stashed again', () => {
    const list = [tab('a', { pinned: true }), tab('b')];
    const next = addStashedTab(list, { id: 'new', url: 'https://a.example/', title: 'A', savedAt: 5 });
    expect(next[0]).toMatchObject({ id: 'new', pinned: true });
  });

  it('moves and steps only inside the own part', () => {
    const list = [tab('a'), tab('p', { pinned: true }), tab('b'), tab('q', { pinned: true })];
    expect(moveBeforeInPart(list, 'a', 'p')).toBe(list);
    expect(moveBeforeInPart(list, 'p', 'b')).toBe(list);
    expect(ids(moveBeforeInPart(list, 'q', 'p'))).toEqual(['q', 'p', 'a', 'b']);
    expect(stepInPart(list, 'p', -1)).toBe(list);
    expect(stepInPart(list, 'q', -1)).not.toBe(list);
    expect(ids(stepInPart(list, 'q', -1))).toEqual(['q', 'p', 'a', 'b']);
    expect(stepInPart(list, 'p', 1)).not.toBe(list);
    expect(stepInPart(list, 'b', 1)).toBe(list);
  });

  it('says where a step is possible, the same way stepInPart moves', () => {
    const list = [tab('a'), tab('p', { pinned: true }), tab('b'), tab('q', { pinned: true })];
    // Displayed order: p, q, a, b. The first of each part cannot go up, the last cannot go down.
    expect(canStepInPart(list, 'p', -1)).toBe(false);
    expect(canStepInPart(list, 'p', 1)).toBe(true);
    expect(canStepInPart(list, 'q', -1)).toBe(true);
    expect(canStepInPart(list, 'q', 1)).toBe(false);
    expect(canStepInPart(list, 'a', -1)).toBe(false);
    expect(canStepInPart(list, 'a', 1)).toBe(true);
    expect(canStepInPart(list, 'b', 1)).toBe(false);
    expect(canStepInPart(list, 'missing', 1)).toBe(false);
    expect(canStepInPart([tab('only')], 'only', -1)).toBe(false);
  });
});

describe('removing and restoring', () => {
  const list = [tab('a'), tab('b'), tab('c'), tab('d')];

  it('remembers the places and puts the items back there', () => {
    const { list: rest, removed } = removeMany(list, ['b', 'd']);
    expect(ids(rest)).toEqual(['a', 'c']);
    expect(ids(restoreRemoved(rest, removed))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('changes nothing when no id is on the list', () => {
    const result = removeMany(list, ['x']);
    expect(result.list).toBe(list);
    expect(result.removed).toEqual([]);
  });

  it('restores at the end when the list became shorter, and not twice', () => {
    const { removed } = removeMany(list, ['d']);
    expect(ids(restoreRemoved([tab('a')], removed))).toEqual(['a', 'd']);
    expect(ids(restoreRemoved(list, removed))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('does not bring back a tab whose address was stashed again meanwhile', () => {
    const { removed } = removeMany(list, ['b']);
    const again = [tab('a'), tab('b2', { url: 'https://b.example/' })];
    expect(ids(restoreRemoved(again, removed, tabAddressTaken))).toEqual(['a', 'b2']);
  });

  it('puts an annotation back at its place', () => {
    const t = tab('a', { annotations: [{ note: '1' }, { note: '3' }] });
    expect(insertAnnotation(t, 1, { note: '2' }).annotations).toEqual([{ note: '1' }, { note: '2' }, { note: '3' }]);
    expect(insertAnnotation(tab('a'), 5, { note: 'x' }).annotations).toEqual([{ note: 'x' }]);
  });
});

describe('auto-archive', () => {
  it('picks the auto-archived tabs that are not pinned', () => {
    const list = [tab('a', { source: 'auto' }), tab('b'), tab('c', { source: 'auto', pinned: true }), tab('d', { source: 'auto' })];
    expect(autoArchivedIds(list)).toEqual(['a', 'd']);
  });
});

describe('dropping a tab on a group', () => {
  const tabs = [tab('a'), tab('b'), tab('c')];
  const groups = [group('g', ['https://x.example/']), group('h', [])];

  it('adds the link to the group and takes the tab off the list', () => {
    const result = moveTabToGroup(tabs, groups, 'b', 'g');
    if (result.status !== 'added') throw new Error('expected added');
    expect(ids(result.tabs)).toEqual(['a', 'c']);
    expect(result.groups[0]!.tabs.map((x) => x.url)).toEqual(['https://x.example/', 'https://b.example/']);
    expect(result.at).toBe(1);
    expect(result.removed).toMatchObject({ index: 1 });
    expect(groups[0]!.tabs).toHaveLength(1);
  });

  it('does not add a page the group already has, even with tracking parameters', () => {
    const g = [group('g', ['https://b.example/?utm_source=x'])];
    expect(moveTabToGroup(tabs, g, 'b', 'g')).toEqual({ status: 'duplicate' });
  });

  it('reports an unknown tab or group', () => {
    expect(moveTabToGroup(tabs, groups, 'zzz', 'g')).toEqual({ status: 'missing' });
    expect(moveTabToGroup(tabs, groups, 'a', 'zzz')).toEqual({ status: 'missing' });
  });

  it('undoes the move: the link leaves the group and the tab returns to its place', () => {
    const result = moveTabToGroup(tabs, groups, 'b', 'g');
    if (result.status !== 'added') throw new Error('expected added');
    const back = undoMoveToGroup(result.tabs, result.groups, 'g', result.removed, result.at);
    expect(ids(back.tabs)).toEqual(['a', 'b', 'c']);
    expect(back.groups[0]!.tabs.map((x) => x.url)).toEqual(['https://x.example/']);
  });
});
