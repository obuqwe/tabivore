import { describe, expect, it } from 'vitest';
import { isSamePage, type StashedGroup, type StashedTab } from '../src/lib/shelf';
import { applyGroupLinkEdit, applyNoteEdit, editingAfterRemoval, groupNamesByPage, pageKey } from '../src/lib/shelf-edit';

const group = (id: string, urls: string[], title = id): StashedGroup => ({
  id,
  title,
  color: 'blue',
  savedAt: 1,
  tabs: urls.map((url) => ({ url, title: url })),
});
const tab = (id: string, extra: Partial<StashedTab> = {}): StashedTab => ({ id, url: `https://${id}.test/`, title: id, savedAt: 1, ...extra });

describe('applyGroupLinkEdit', () => {
  const link = { url: 'https://new.test/', title: 'New' };

  it('edits the link at the place when it is still the one', () => {
    const list = [group('g', ['https://a.test/', 'https://b.test/'])];
    const result = applyGroupLinkEdit(list, 'g', 1, 'https://b.test/', link);
    expect(result.status).toBe('ok');
    expect(result.list[0]!.tabs.map((x) => x.url)).toEqual(['https://a.test/', 'https://new.test/']);
  });

  it('finds the link by its address when the places moved', () => {
    const list = [group('g', ['https://x.test/', 'https://a.test/', 'https://b.test/'])];
    const result = applyGroupLinkEdit(list, 'g', 1, 'https://b.test/', link);
    expect(result.status).toBe('ok');
    expect(result.list[0]!.tabs.map((x) => x.url)).toEqual(['https://x.test/', 'https://a.test/', 'https://new.test/']);
  });

  it('writes nothing when the link is gone or the group is', () => {
    const list = [group('g', ['https://a.test/'])];
    const gone = applyGroupLinkEdit(list, 'g', 0, 'https://zzz.test/', link);
    expect(gone.status).toBe('changed');
    expect(gone.list).toBe(list);
    expect(applyGroupLinkEdit(list, 'nope', 0, 'https://a.test/', link).status).toBe('missing');
  });
});

describe('applyNoteEdit', () => {
  it('adds a new note to a tab', () => {
    const result = applyNoteEdit([tab('a')], 'a', 'new', undefined, 'hello');
    expect(result.status).toBe('ok');
    expect(result.list[0]!.annotations).toEqual([{ note: 'hello' }]);
  });

  it('sets the note of the annotation with the same quote', () => {
    const list = [tab('a', { annotations: [{ quote: 'q1' }, { quote: 'q2', note: 'old' }] })];
    const result = applyNoteEdit(list, 'a', 1, 'q2', 'fresh');
    expect(result.status).toBe('ok');
    expect(result.list[0]!.annotations![1]).toEqual({ quote: 'q2', note: 'fresh' });
  });

  it('writes nothing when the annotation moved or the tab is gone', () => {
    const list = [tab('a', { annotations: [{ quote: 'other' }] })];
    const moved = applyNoteEdit(list, 'a', 0, 'q2', 'x');
    expect(moved.status).toBe('changed');
    expect(moved.list).toBe(list);
    expect(applyNoteEdit(list, 'a', 3, 'q', 'x').status).toBe('changed');
    expect(applyNoteEdit(list, 'zzz', 'new', undefined, 'x').status).toBe('missing');
  });
});

describe('editingAfterRemoval', () => {
  const at = (n: number | 'new') => ({ id: 'a', at: n, draft: 'text' });

  it('keeps the editor of another annotation, shifting it when one before it went', () => {
    expect(editingAfterRemoval(at(2), 'a', 0)).toEqual(at(1));
    expect(editingAfterRemoval(at(0), 'a', 2)).toEqual(at(0));
  });

  it('closes the editor of the removed annotation only', () => {
    expect(editingAfterRemoval(at(1), 'a', 1)).toBeNull();
  });

  it('leaves editors of other tabs and new notes alone', () => {
    expect(editingAfterRemoval(at(1), 'b', 0)).toEqual(at(1));
    expect(editingAfterRemoval(at('new'), 'a', 0)).toEqual(at('new'));
    expect(editingAfterRemoval(null, 'a', 0)).toBeNull();
  });
});

describe('pageKey', () => {
  const urls = [
    'https://example.com/a',
    'http://www.example.com/a/',
    'https://example.com/a?utm_source=x',
    'https://example.com/a#section',
    'https://example.com/a?b=2&a=1',
    'https://example.com/a?a=1&b=2',
    'https://example.com/a#/route',
    'https://example.com/b',
    'https://example.com:8080/a',
    'https://other.com/a',
    'chrome://extensions',
    'file:///tmp/x',
    'not a url',
  ];

  it('is equal exactly when isSamePage says the same page', () => {
    for (const a of urls) {
      for (const b of urls) {
        const ka = pageKey(a);
        const kb = pageKey(b);
        expect(ka !== undefined && ka === kb, `${a} ~ ${b}`).toBe(isSamePage(a, b));
      }
    }
  });
});

describe('groupNamesByPage', () => {
  it('lists each group once per page, in order, with a name for untitled ones', () => {
    const groups = [
      group('g1', ['https://a.test/', 'https://a.test/#frag'], 'One'),
      group('g2', ['https://a.test/', 'https://b.test/'], ''),
    ];
    const names = groupNamesByPage(groups, 'Untitled');
    expect(names.get(pageKey('https://a.test/')!)).toBe('One, Untitled');
    expect(names.get(pageKey('https://b.test/')!)).toBe('Untitled');
    expect(names.get(pageKey('https://c.test/')!)).toBeUndefined();
  });
});
