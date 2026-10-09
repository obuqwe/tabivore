import { describe, expect, it } from 'vitest';
import { groupMatches, highlightParts, moveBefore, visibleGroupTabs, type StashedGroup } from '../src/lib/shelf';

const group = (title: string, ...tabs: Array<[string, string]>): StashedGroup => ({
  id: 'g',
  title,
  color: 'red',
  savedAt: 1,
  tabs: tabs.map(([t, url]) => ({ title: t, url })),
});

const work = group('Work', ['First', 'https://one.example/a'], ['Second', 'https://two.example/b?utm_source=x&id=7'], ['Third', 'https://three.example/']);

describe('visibleGroupTabs', () => {
  const titles = (q: string, g = work) => visibleGroupTabs(g, q).map((t) => t.title);

  it('shows every link for a blank query', () => {
    expect(titles('')).toEqual(['First', 'Second', 'Third']);
    expect(titles('   ')).toEqual(['First', 'Second', 'Third']);
  });

  it('keeps every link when the query matches the group title', () => {
    expect(titles('work')).toEqual(['First', 'Second', 'Third']);
    expect(titles('WORK')).toEqual(['First', 'Second', 'Third']);
  });

  it('keeps only the found links otherwise, in the original order', () => {
    expect(titles('second')).toEqual(['Second']);
    expect(titles('example')).toEqual(['First', 'Second', 'Third']);
    expect(titles('three.example')).toEqual(['Third']);
  });

  it('mixes group-title words with link words', () => {
    expect(titles('work first')).toEqual(['First']);
    expect(titles('first second')).toEqual([]); // no single link has both
  });

  it('finds an address regardless of tracking parameters', () => {
    expect(titles('two.example/b?id=7')).toEqual(['Second']);
  });

  it('returns nothing when nothing matches, and never mutates the group', () => {
    const before = JSON.stringify(work);
    expect(titles('zzz')).toEqual([]);
    expect(JSON.stringify(work)).toBe(before);
  });

  it('agrees with groupMatches', () => {
    for (const q of ['', 'work', 'second', 'work first', 'first second', 'zzz', 'two.example/b?id=7']) {
      expect(groupMatches(work, q)).toBe(visibleGroupTabs(work, q).length > 0);
    }
  });
});

describe('highlightParts', () => {
  const marked = (text: string, q: string) => highlightParts(text, q).filter((p) => p.match).map((p) => p.text);
  const joined = (text: string, q: string) => highlightParts(text, q).map((p) => p.text).join('');

  it('is one plain part for a blank query', () => {
    expect(highlightParts('Hello', '')).toEqual([{ text: 'Hello', match: false }]);
    expect(highlightParts('Hello', '  ')).toEqual([{ text: 'Hello', match: false }]);
  });

  it('marks matches case-insensitively and keeps the original text', () => {
    expect(highlightParts('Hello World', 'wor')).toEqual([
      { text: 'Hello ', match: false },
      { text: 'Wor', match: true },
      { text: 'ld', match: false },
    ]);
  });

  it('marks every term, and every occurrence', () => {
    expect(marked('red fox, red hen', 'red hen')).toEqual(['red', 'red', 'hen']);
  });

  it('merges overlapping and adjacent matches', () => {
    expect(marked('abcdef', 'abc cde')).toEqual(['abcde']);
    expect(marked('abcd', 'ab cd')).toEqual(['abcd']);
  });

  it('always reassembles to the original text', () => {
    for (const q of ['', 'a', 'ab', 'b a', 'zzz', 'é']) expect(joined('abracadabra é', q)).toBe('abracadabra é');
  });

  it('treats regex characters literally', () => {
    expect(marked('a.c abc (x)', 'a.c')).toEqual(['a.c']);
    expect(marked('f(x) + g', '(')).toEqual(['(']);
    expect(marked('a+b', '+')).toEqual(['+']);
    expect(() => highlightParts('x', '[')).not.toThrow();
  });

  it('has no match part when nothing is found', () => {
    expect(highlightParts('Hello', 'zzz')).toEqual([{ text: 'Hello', match: false }]);
  });
});

describe('moveBefore', () => {
  const list = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const ids = (l: Array<{ id: string }>) => l.map((x) => x.id).join('');

  it('moves down and up like moveItem', () => {
    expect(ids(moveBefore(list, 'a', 'c'))).toBe('bcad');
    expect(ids(moveBefore(list, 'd', 'b'))).toBe('adbc');
  });

  it('can go to the first and the last position', () => {
    expect(ids(moveBefore(list, 'c', 'a'))).toBe('cabd');
    expect(ids(moveBefore(list, 'a', 'd'))).toBe('bcda');
  });

  it('returns the same array for the same id or an unknown id', () => {
    expect(moveBefore(list, 'a', 'a')).toBe(list);
    expect(moveBefore(list, 'x', 'a')).toBe(list);
    expect(moveBefore(list, 'a', 'x')).toBe(list);
  });

  it('does not mutate its input and keeps the item objects', () => {
    const copy = [...list];
    const next = moveBefore(list, 'a', 'd');
    expect(list).toEqual(copy);
    expect(next[3]).toBe(list[0]);
  });

  it('handles a single item', () => {
    const one = [{ id: 'a' }];
    expect(moveBefore(one, 'a', 'a')).toBe(one);
  });
});
