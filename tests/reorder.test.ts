import { describe, expect, it } from 'vitest';
import { stepItem } from '../src/lib/reorder';

const list = () => [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }];
const ids = (items: { id: string }[]) => items.map((item) => item.id);

describe('stepItem', () => {
  it('moves an item one place up or down', () => {
    expect(ids(stepItem(list(), 'c', -1))).toEqual(['a', 'c', 'b', 'd', 'e']);
    expect(ids(stepItem(list(), 'c', 1))).toEqual(['a', 'b', 'd', 'c', 'e']);
  });

  it('moves the first item down and the last item up', () => {
    expect(ids(stepItem(list(), 'a', 1))).toEqual(['b', 'a', 'c', 'd', 'e']);
    expect(ids(stepItem(list(), 'e', -1))).toEqual(['a', 'b', 'c', 'e', 'd']);
  });

  it('leaves the list as it is at the ends', () => {
    const items = list();
    expect(stepItem(items, 'a', -1)).toBe(items);
    expect(stepItem(items, 'e', 1)).toBe(items);
  });

  it('leaves the list as it is for an unknown id or an empty list', () => {
    const items = list();
    expect(stepItem(items, 'zzz', 1)).toBe(items);
    expect(stepItem([], 'a', 1)).toEqual([]);
  });

  it('does not change the list it was given', () => {
    const items = list();
    stepItem(items, 'b', 1);
    expect(ids(items)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('handles a single item', () => {
    const one = [{ id: 'only' }];
    expect(stepItem(one, 'only', -1)).toBe(one);
    expect(stepItem(one, 'only', 1)).toBe(one);
  });
});
