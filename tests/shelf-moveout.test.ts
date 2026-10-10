import { describe, expect, it } from 'vitest';
import {
  moveLinkBetweenGroups,
  moveTabOutOfGroup,
  undoMoveBetweenGroups,
  undoMoveOutOfGroup,
  type StashedGroup,
  type StashedTab,
} from '../src/lib/shelf';

const tab = (id: string, url: string): StashedTab => ({ id, url, title: id, savedAt: 1 });
const group = (id: string, urls: string[]): StashedGroup => ({
  id,
  title: id,
  color: 'blue',
  savedAt: 1,
  tabs: urls.map((url) => ({ url, title: url })),
});

describe('moveTabOutOfGroup', () => {
  it('makes the link a separate newest tab and removes it from the group', () => {
    const moved = moveTabOutOfGroup([tab('a', 'https://a.test/')], [group('g', ['https://x.test/', 'https://y.test/'])], 'g', 1, 'new', 99);
    expect(moved.status).toBe('moved');
    if (moved.status !== 'moved') return;
    expect(moved.tabs.map((t) => t.id)).toEqual(['new', 'a']);
    expect(moved.tabs[0]).toMatchObject({ url: 'https://y.test/', savedAt: 99 });
    expect(moved.groups[0]!.tabs.map((t) => t.url)).toEqual(['https://x.test/']);
    expect(moved.removedGroup).toBeUndefined();
  });

  it('only removes the link when the shelf already has that address', () => {
    const moved = moveTabOutOfGroup([tab('a', 'https://y.test/')], [group('g', ['https://x.test/', 'https://y.test/'])], 'g', 1, 'new');
    if (moved.status !== 'moved') throw new Error('expected moved');
    expect(moved.created).toBeUndefined();
    expect(moved.tabs.map((t) => t.id)).toEqual(['a']);
    expect(moved.groups[0]!.tabs).toHaveLength(1);
  });

  it('removes a group left without links, and the undo brings it back at its place', () => {
    const groups = [group('g1', ['https://1.test/']), group('g2', ['https://2.test/']), group('g3', ['https://3.test/'])];
    const moved = moveTabOutOfGroup([], groups, 'g2', 0, 'new');
    if (moved.status !== 'moved') throw new Error('expected moved');
    expect(moved.groups.map((g) => g.id)).toEqual(['g1', 'g3']);
    const back = undoMoveOutOfGroup(moved.tabs, moved.groups, 'g2', moved);
    expect(back.groups.map((g) => g.id)).toEqual(['g1', 'g2', 'g3']);
    expect(back.tabs).toEqual([]);
  });

  it('undo puts the link back at its position and drops the new tab', () => {
    const groups = [group('g', ['https://a.test/', 'https://b.test/', 'https://c.test/'])];
    const moved = moveTabOutOfGroup([], groups, 'g', 1, 'new');
    if (moved.status !== 'moved') throw new Error('expected moved');
    expect(moved.groups[0]!.tabs.map((t) => t.url)).toEqual(['https://a.test/', 'https://c.test/']);
    const back = undoMoveOutOfGroup(moved.tabs, moved.groups, 'g', moved);
    expect(back.groups[0]!.tabs.map((t) => t.url)).toEqual(['https://a.test/', 'https://b.test/', 'https://c.test/']);
    expect(back.tabs).toEqual([]);
  });

  it('reports a missing group or link', () => {
    expect(moveTabOutOfGroup([], [group('g', ['https://a.test/'])], 'nope', 0, 'n').status).toBe('missing');
    expect(moveTabOutOfGroup([], [group('g', ['https://a.test/'])], 'g', 5, 'n').status).toBe('missing');
  });
});

import { linkDragData, parseLinkDrag } from '../src/lib/drag';

describe('link drag data', () => {
  it('round-trips the group id and position', () => {
    expect(parseLinkDrag(linkDragData('g-1', 3))).toEqual({ groupId: 'g-1', index: 3 });
  });

  it('rejects data that is not a link drag', () => {
    for (const bad of [undefined, '', 'g-1', 'g-1\nx', 'g-1\n-1', 'g-1\n1.5', '\n2']) expect(parseLinkDrag(bad)).toBeUndefined();
  });
});

describe('moveLinkBetweenGroups', () => {
  const two = () => [group('a', ['https://1.test/', 'https://2.test/']), group('b', ['https://3.test/'])];

  it('appends the link to the target and removes it from the source', () => {
    const moved = moveLinkBetweenGroups(two(), 'a', 0, 'b');
    if (moved.status !== 'moved') throw new Error('expected moved');
    expect(moved.groups.find((g) => g.id === 'a')!.tabs.map((t) => t.url)).toEqual(['https://2.test/']);
    expect(moved.groups.find((g) => g.id === 'b')!.tabs.map((t) => t.url)).toEqual(['https://3.test/', 'https://1.test/']);
  });

  it('does nothing for the same group, a duplicate page or a missing link', () => {
    expect(moveLinkBetweenGroups(two(), 'a', 0, 'a').status).toBe('same');
    const withTwin = [group('a', ['https://x.test/p?utm_source=n']), group('b', ['https://x.test/p'])];
    expect(moveLinkBetweenGroups(withTwin, 'a', 0, 'b').status).toBe('duplicate');
    expect(moveLinkBetweenGroups(two(), 'a', 9, 'b').status).toBe('missing');
    expect(moveLinkBetweenGroups(two(), 'nope', 0, 'b').status).toBe('missing');
  });

  it('removes a source group left empty, and the undo restores both groups', () => {
    const groups = [group('a', ['https://1.test/']), group('b', ['https://3.test/']), group('c', ['https://4.test/'])];
    const moved = moveLinkBetweenGroups(groups, 'a', 0, 'c');
    if (moved.status !== 'moved') throw new Error('expected moved');
    expect(moved.groups.map((g) => g.id)).toEqual(['b', 'c']);
    const back = undoMoveBetweenGroups(moved.groups, 'a', 'c', moved);
    expect(back.map((g) => g.id)).toEqual(['a', 'b', 'c']);
    expect(back.find((g) => g.id === 'c')!.tabs.map((t) => t.url)).toEqual(['https://4.test/']);
    expect(back.find((g) => g.id === 'a')!.tabs.map((t) => t.url)).toEqual(['https://1.test/']);
  });

  it('undo puts the link back at its place in the source', () => {
    const moved = moveLinkBetweenGroups(two(), 'a', 0, 'b');
    if (moved.status !== 'moved') throw new Error('expected moved');
    const back = undoMoveBetweenGroups(moved.groups, 'a', 'b', moved);
    expect(back.find((g) => g.id === 'a')!.tabs.map((t) => t.url)).toEqual(['https://1.test/', 'https://2.test/']);
    expect(back.find((g) => g.id === 'b')!.tabs.map((t) => t.url)).toEqual(['https://3.test/']);
  });
});
