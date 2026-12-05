import { describe, expect, it } from 'vitest';
import {
  ORPHAN,
  addOpener,
  detachFromWindow,
  emptyState,
  isLinkOpened,
  mruCandidates,
  parentOf,
  removeTab,
  replaceTab,
  touch,
} from '../src/lib/tab-state';

describe('tab-state', () => {
  it('knows which tabs were opened by a link', () => {
    const s = emptyState();
    addOpener(s, 2, 1);
    expect(isLinkOpened(s, 2)).toBe(true);
    expect(isLinkOpened(s, 1)).toBe(false);
    expect(parentOf(s, 2)).toBe(1);
  });

  it('moves children to the grandparent when the parent closes', () => {
    const s = emptyState();
    addOpener(s, 2, 1);
    addOpener(s, 3, 2);
    removeTab(s, 2);
    expect(parentOf(s, 3)).toBe(1);
    expect(isLinkOpened(s, 2)).toBe(false);
  });

  it('keeps a child link-opened but parentless when the parent was a root tab', () => {
    const s = emptyState();
    addOpener(s, 2, 1);
    removeTab(s, 1);
    expect(isLinkOpened(s, 2)).toBe(true);
    expect(parentOf(s, 2)).toBeUndefined();
    expect(s.openers[2]).toBe(ORPHAN);
  });

  it('keeps orphans orphaned when their parent closes', () => {
    const s = emptyState();
    addOpener(s, 2, 1);
    addOpener(s, 3, 2);
    removeTab(s, 1); // 2 becomes orphan
    removeTab(s, 2); // 3 inherits the orphan marker
    expect(isLinkOpened(s, 3)).toBe(true);
    expect(parentOf(s, 3)).toBeUndefined();
  });

  it('carries relations over when a tab id is replaced', () => {
    const s = emptyState();
    addOpener(s, 2, 1);
    addOpener(s, 3, 2);
    touch(s, 7, 2);
    replaceTab(s, 2, 20);
    expect(parentOf(s, 20)).toBe(1);
    expect(parentOf(s, 3)).toBe(20);
    expect(isLinkOpened(s, 2)).toBe(false);
    expect(mruCandidates(s, 7, -1)).toEqual([20]);
  });

  it('orders recency newest first without duplicates and caps its length', () => {
    const s = emptyState();
    for (let id = 1; id <= 30; id++) touch(s, 1, id);
    touch(s, 1, 25);
    const list = mruCandidates(s, 1, -1);
    expect(list[0]).toBe(25);
    expect(new Set(list).size).toBe(list.length);
    expect(list).toHaveLength(20);
  });

  it('excludes the given tab and drops closed or moved tabs from recency', () => {
    const s = emptyState();
    touch(s, 1, 1);
    touch(s, 1, 2);
    touch(s, 1, 3);
    expect(mruCandidates(s, 1, 3)).toEqual([2, 1]);
    removeTab(s, 2);
    detachFromWindow(s, 1, 1);
    expect(mruCandidates(s, 1, 99)).toEqual([3]);
  });
});

it('avoids a self-parent after replacement and removes empty recency lists', () => {
  const state = emptyState();
  addOpener(state, 1, 2);
  replaceTab(state, 1, 2);
  expect(parentOf(state, 2)).toBeUndefined();
  touch(state, 4, 2);
  removeTab(state, 2);
  expect(state.mru).toEqual({});
});
