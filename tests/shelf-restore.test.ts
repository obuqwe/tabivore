import { describe, expect, it } from 'vitest';
import {
  MAX_ANNOTATIONS,
  addStashedTab,
  autoArchivedIds,
  editGroupTab,
  insertAnnotation,
  removeAnnotation,
  removeGroupTab,
  renameGroup,
  resolveLinkIndex,
  restoreStashedTabs,
  setAnnotationNote,
  undoMoveBetweenGroups,
  undoMoveOutOfGroup,
  undoMoveToGroup,
  moveLinkBetweenGroups,
  moveTabOutOfGroup,
  moveTabToGroup,
  type Annotation,
  type StashedGroup,
  type StashedTab,
} from '../src/lib/shelf';

const tab = (id: string, url = `https://${id}.test/`, extra: Partial<StashedTab> = {}): StashedTab => ({ id, url, title: id, savedAt: 1, ...extra });
const group = (id: string, urls: string[]): StashedGroup => ({ id, title: id, color: 'blue', savedAt: 1, tabs: urls.map((url) => ({ url, title: url })) });

describe('addStashedTab and the source of an entry', () => {
  it('keeps a manual entry manual when auto-archive meets the page again', () => {
    const manual = tab('m', 'https://a.test/', { annotations: [{ note: 'why' }], pinned: true });
    const [merged] = addStashedTab([manual], tab('auto', 'https://a.test/', { source: 'auto' }));
    expect(merged!.source).toBeUndefined();
    expect(merged!.annotations).toEqual([{ note: 'why' }]);
    expect(merged!.pinned).toBe(true);
    expect(autoArchivedIds([merged!])).toEqual([]);
  });

  it('keeps an auto entry auto for auto-archive, and lets the user claim it', () => {
    const auto = tab('x', 'https://a.test/', { source: 'auto' });
    expect(addStashedTab([auto], tab('y', 'https://a.test/', { source: 'auto' }))[0]!.source).toBe('auto');
    expect(addStashedTab([auto], tab('y', 'https://a.test/'))[0]!.source).toBeUndefined();
    expect(addStashedTab([], tab('z', 'https://b.test/', { source: 'auto' }))[0]!.source).toBe('auto');
  });
});

describe('restoring removed tabs', () => {
  it('puts the tab back at its place', () => {
    const r = restoreStashedTabs([tab('a'), tab('c')], [{ item: tab('b'), index: 1 }]);
    expect(r.applied).toBe(true);
    expect(r.list.map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('merges notes and pin into the entry that took its address, instead of dropping them', () => {
    const now = tab('new', 'https://a.test/', { annotations: [{ note: 'mine' }] });
    const removed = tab('old', 'https://a.test/', { annotations: [{ note: 'mine' }, { quote: 'q', note: 'n' }], pinned: true });
    const r = restoreStashedTabs([now], [{ item: removed, index: 0 }]);
    expect(r.applied).toBe(true);
    expect(r.list).toHaveLength(1);
    expect(r.list[0]).toMatchObject({ id: 'new', annotations: [{ note: 'mine' }, { quote: 'q', note: 'n' }], pinned: true });
  });

  it('says nothing was applied when it is all there already', () => {
    const list = [tab('a')];
    expect(restoreStashedTabs(list, [{ item: tab('a'), index: 0 }])).toEqual({ list, applied: false });
    const same = [tab('n', 'https://a.test/', { annotations: [{ note: 'x' }] })];
    expect(restoreStashedTabs(same, [{ item: tab('o', 'https://a.test/', { annotations: [{ note: 'x' }] }), index: 0 }]).applied).toBe(false);
  });
});

describe('insertAnnotation at the limit', () => {
  const full = (): StashedTab => tab('a', undefined, { annotations: Array.from({ length: MAX_ANNOTATIONS }, (_, i) => ({ note: `n${i}` })) });

  it('keeps the restored one even when it goes first, dropping the oldest of the others', () => {
    const next = insertAnnotation(full(), 0, { note: 'back' });
    expect(next.annotations).toHaveLength(MAX_ANNOTATIONS);
    expect(next.annotations![0]).toEqual({ note: 'back' });
    expect(next.annotations!.some((a) => a.note === 'n0')).toBe(false);
    expect(next.annotations!.at(-1)).toEqual({ note: `n${MAX_ANNOTATIONS - 1}` });
  });

  it('drops the oldest when the restored one is in the middle', () => {
    const next = insertAnnotation(full(), 10, { note: 'back' });
    expect(next.annotations![9]).toEqual({ note: 'back' });
    expect(next.annotations).toHaveLength(MAX_ANNOTATIONS);
    expect(next.annotations![0]).toEqual({ note: 'n1' });
  });
});

describe('positions checked against the content', () => {
  const g = group('g', ['https://a/', 'https://b/', 'https://c/']);

  it('finds a link by its address when the list moved', () => {
    expect(resolveLinkIndex(g.tabs, 1, 'https://b/')).toBe(1);
    expect(resolveLinkIndex(g.tabs, 0, 'https://c/')).toBe(2);
    expect(resolveLinkIndex(g.tabs, 0, 'https://nope/')).toBe(-1);
    expect(resolveLinkIndex(g.tabs, 5)).toBe(-1);
    expect(resolveLinkIndex(g.tabs, 2)).toBe(2);
  });

  it('removeGroupTab and editGroupTab act on the expected link, or on none', () => {
    expect(removeGroupTab(g, 0, 'https://c/').tabs.map((t) => t.url)).toEqual(['https://a/', 'https://b/']);
    expect(removeGroupTab(g, 0, 'https://gone/')).toBe(g);
    expect(editGroupTab(g, 0, { url: 'https://z/', title: 'Z' }, 'https://b/').tabs.map((t) => t.url)).toEqual(['https://a/', 'https://z/', 'https://c/']);
    expect(editGroupTab(g, 0, { url: 'https://z/', title: 'Z' }, 'https://gone/')).toBe(g);
    expect(removeGroupTab(g, 1).tabs).toHaveLength(2); // without a check, the position alone counts
  });

  it('setAnnotationNote and removeAnnotation follow the annotation, and leave the tab alone when it is gone', () => {
    const a: Annotation = { quote: 'q1' };
    const b: Annotation = { quote: 'q2', note: 'n' };
    const t = tab('t', undefined, { annotations: [a, b] });
    expect(setAnnotationNote(t, 0, 'new', b).annotations).toEqual([a, { quote: 'q2', note: 'new' }]);
    expect(removeAnnotation(t, 0, b).annotations).toEqual([a]);
    expect(setAnnotationNote(t, 0, 'x', { quote: 'gone' })).toBe(t);
    expect(removeAnnotation(t, 0, { quote: 'gone' })).toBe(t);
    expect(removeAnnotation(t, 1).annotations).toEqual([a]);
  });
});

describe('renameGroup', () => {
  it('changes only the title of that group', () => {
    const list = [group('a', []), group('b', [])];
    const next = renameGroup(list, 'b', '  Work  ');
    expect(next.map((g) => g.title)).toEqual(['a', 'Work']);
    expect(next[0]).toBe(list[0]);
    expect({ ...next[1]!, title: 'b' }).toEqual(list[1]);
    expect(renameGroup(list, 'zzz', 'x')).toBe(list);
    expect(renameGroup(list, 'a', 'a')).toBe(list);
    expect(renameGroup(list, 'a', '').find((g) => g.id === 'a')!.title).toBe('');
  });
});

describe('undo reports whether it applied', () => {
  it('undoMoveToGroup: tab back, link out; not applied when the tab is already there', () => {
    const t = tab('t', 'https://t/');
    const moved = moveTabToGroup([t], [group('g', ['https://x/'])], 't', 'g');
    if (moved.status !== 'added') throw new Error('added');
    const undone = undoMoveToGroup(moved.tabs, moved.groups, 'g', moved.removed, moved.at);
    expect(undone.applied).toBe(true);
    expect(undone.tabs.map((x) => x.id)).toEqual(['t']);
    expect(undone.groups[0]!.tabs.map((x) => x.url)).toEqual(['https://x/']);
    const again = undoMoveToGroup(undone.tabs, undone.groups, 'g', moved.removed, moved.at);
    expect(again.applied).toBe(false);
    expect(again.groups).toBe(undone.groups);
  });

  it('undoMoveOutOfGroup keeps the created tab when it gained a note or a pin', () => {
    const moved = moveTabOutOfGroup([], [group('g', ['https://x/', 'https://y/'])], 'g', 1, 'new', 5);
    if (moved.status !== 'moved') throw new Error('moved');
    const edited = moved.tabs.map((t) => (t.id === 'new' ? { ...t, annotations: [{ note: 'kept' }] } : t));
    const undone = undoMoveOutOfGroup(edited, moved.groups, 'g', moved);
    expect(undone.applied).toBe(true);
    expect(undone.tabs.map((t) => t.id)).toEqual(['new']);
    expect(undone.groups[0]!.tabs.map((x) => x.url)).toEqual(['https://x/', 'https://y/']);
    const plain = undoMoveOutOfGroup(moved.tabs, moved.groups, 'g', moved);
    expect(plain.tabs).toEqual([]);
  });

  it('undoMoveOutOfGroup does nothing when the group is gone or already has the link', () => {
    const moved = moveTabOutOfGroup([], [group('g', ['https://x/', 'https://y/'])], 'g', 1, 'new', 5);
    if (moved.status !== 'moved') throw new Error('moved');
    expect(undoMoveOutOfGroup(moved.tabs, [], 'g', moved).applied).toBe(false);
    expect(undoMoveOutOfGroup(moved.tabs, [group('g', ['https://y/'])], 'g', moved)).toMatchObject({ applied: false, tabs: moved.tabs });
  });

  it('undoMoveBetweenGroups leaves the groups alone when the link left the target', () => {
    const groups = [group('a', ['https://1/', 'https://2/']), group('b', ['https://3/'])];
    const moved = moveLinkBetweenGroups(groups, 'a', 0, 'b');
    if (moved.status !== 'moved') throw new Error('moved');
    expect(undoMoveBetweenGroups(moved.groups, 'a', 'b', moved)).toEqual(groups);
    const edited = moved.groups.map((g) => (g.id === 'b' ? { ...g, tabs: g.tabs.slice(0, 1) } : g));
    expect(undoMoveBetweenGroups(edited, 'a', 'b', moved)).toBe(edited);
  });
});
