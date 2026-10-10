import { describe, expect, it } from 'vitest';
import { addSite, addSuggested, dismissHost, findDuplicate, siteKey, tileFromTopSite } from '../src/lib/site-list';
import { normalizeHosts } from '../src/lib/excluded-hosts';
import { linkKind, pageOf } from '../src/lib/open-link';
import { moveBefore, removeMany, restoreRemoved } from '../src/lib/shelf';

const site = (id: string, url: string) => ({ id, title: id, url });

describe('permanent sites', () => {
  it('knows the www and trailing-slash variants of one address', () => {
    expect(siteKey('https://www.github.com/')).toBe(siteKey('http://github.com'));
    expect(siteKey('https://github.com/a/')).toBe(siteKey('https://github.com/a#top'));
    expect(siteKey('https://github.com/a')).not.toBe(siteKey('https://github.com/b'));
  });

  it('adds a site once, however many times the add runs', () => {
    const one = addSite([], site('1', 'https://github.com/'));
    expect(addSite(one, site('2', 'https://www.github.com'))).toBe(one);
    expect(addSite(one, site('1', 'https://elsewhere.com/'))).toBe(one);
    expect(addSite(one, site('3', 'https://github.com/rust'))).toHaveLength(2);
  });

  it('finds a duplicate of an edited site, not the site itself', () => {
    const list = [site('1', 'https://a.com/'), site('2', 'https://b.com/')];
    expect(findDuplicate(list, '1', 'https://www.a.com')).toBeUndefined();
    expect(findDuplicate(list, '2', 'https://a.com')?.id).toBe('1');
  });

  it('makes the tile of a most visited page from its origin only', () => {
    const tile = tileFromTopSite({ url: 'https://example.com/a/b?token=1#x', title: 'x' }, 'Example', 'i');
    expect(tile).toEqual({ id: 'i', title: 'Example', url: 'https://example.com/' });
    expect(tileFromTopSite({ url: 'chrome://flags', title: '' }, 't', 'i')).toBeUndefined();
  });

  it('adds a suggested tile once per domain and dismisses a host once', () => {
    const list = [site('1', 'https://www.example.com/page')];
    expect(addSuggested(list, site('2', 'https://example.com/'))).toBe(list);
    const hosts = dismissHost(['a.com'], 'b.com');
    expect(dismissHost(hosts, 'b.com')).toBe(hosts);
  });

  it('moves by id and brings a removed site back to its place', () => {
    const list = [site('a', 'https://a.com/'), site('b', 'https://b.com/'), site('c', 'https://c.com/')];
    expect(moveBefore(list, 'c', 'a').map((s) => s.id)).toEqual(['c', 'a', 'b']);
    expect(moveBefore(list, 'zzz', 'a')).toBe(list);
    const { list: rest, removed } = removeMany(list, ['b']);
    expect(restoreRemoved(rest, removed).map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('excluded hosts', () => {
  it('keeps host names only, lower case, without www and duplicates', () => {
    expect(
      normalizeHosts(['  Figma.com ', 'https://www.Figma.com/file/abc?x=1', '', 'localhost:3000', 'WWW.example.org.', '*.docs.dev', 'bad host']),
    ).toEqual(['figma.com', 'localhost', 'example.org', 'docs.dev']);
  });
});

describe('bookmark links', () => {
  it('opens web links as links, browser pages through the tabs API, and never runs code', () => {
    expect(linkKind('https://example.com/')).toBe('web');
    expect(linkKind('chrome://settings')).toBe('browser');
    expect(linkKind('file:///Users/me/a.pdf')).toBe('browser');
    expect(linkKind('javascript:alert(1)')).toBe('blocked');
    expect(linkKind('  JavaScript:void(0)')).toBe('blocked');
    expect(linkKind('data:text/html,hi')).toBe('blocked');
    expect(linkKind('not a url')).toBe('blocked');
  });

  it('draws a folder in portions', () => {
    const list = Array.from({ length: 450 }, (_, i) => i);
    expect(pageOf(list, 200)).toMatchObject({ rest: 250 });
    expect(pageOf(list, 600).rest).toBe(0);
  });
});
