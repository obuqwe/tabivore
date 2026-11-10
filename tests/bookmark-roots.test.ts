import { describe, expect, it } from 'vitest';
import { bookmarkBarId, bookmarkRoot } from '../src/lib/bookmark-roots';

describe('bookmark roots', () => {
  it('knows the bookmarks bar of both browsers', () => {
    expect(bookmarkBarId(false)).toBe('1');
    expect(bookmarkBarId(true)).toBe('toolbar_____');
  });

  it('names the top folders by their ids in each browser', () => {
    expect(bookmarkRoot('2', false)).toBe('other');
    expect(bookmarkRoot('unfiled_____', true)).toBe('other');
    expect(bookmarkRoot('mobile______', true)).toBe('mobile');
    expect(bookmarkRoot('menu________', true)).toBeUndefined();
    expect(bookmarkRoot('1', true)).toBeUndefined();
  });
});
