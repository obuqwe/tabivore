import { describe, expect, it } from 'vitest';
import { ICON_LIMIT, ICON_REFRESH_MS, iconKey, needsIcon, withIcons, type IconCache } from '../src/lib/site-icons-core';

const png = 'data:image/png;base64,AAAA';

describe('iconKey', () => {
  it('keys icons by domain without www', () => {
    expect(iconKey('https://www.example.com/a?b')).toBe('example.com');
    expect(iconKey('http://sub.example.com/')).toBe('sub.example.com');
  });
  it('gives no key to addresses without a site', () => {
    expect(iconKey('about:blank')).toBe('');
    expect(iconKey('file:///tmp/a.html')).toBe('');
    expect(iconKey('not a url')).toBe('');
  });
});

describe('needsIcon', () => {
  it('asks for missing and stale icons only', () => {
    const cache: IconCache = { 'a.com': { icon: png, at: 1000 } };
    expect(needsIcon(cache, 'a.com', 2000)).toBe(false);
    expect(needsIcon(cache, 'a.com', 1000 + ICON_REFRESH_MS + 1)).toBe(true);
    expect(needsIcon(cache, 'b.com', 2000)).toBe(true);
    expect(needsIcon(cache, '', 2000)).toBe(false);
  });
});

describe('withIcons', () => {
  it('adds pictures and ignores anything that is not an image data URL', () => {
    const next = withIcons({}, [['a.com', png], ['b.com', 'https://b.com/favicon.ico'], ['', png]], 5);
    expect(next).toEqual({ 'a.com': { icon: png, at: 5 } });
  });
  it('returns undefined when nothing is new', () => {
    expect(withIcons({}, [['b.com', 'javascript:1']], 5)).toBeUndefined();
  });
  it('drops the oldest sites beyond the limit', () => {
    const cache: IconCache = {};
    for (let i = 0; i < ICON_LIMIT; i++) cache[`s${i}.com`] = { icon: png, at: i };
    const next = withIcons(cache, [['new.com', png]], ICON_LIMIT + 1)!;
    expect(Object.keys(next)).toHaveLength(ICON_LIMIT);
    expect(next['s0.com']).toBeUndefined();
    expect(next['new.com']).toBeDefined();
  });
});

it('bounds large icon batches by total size and excludes uppercase file schemes', () => {
  const icon = png + 'a'.repeat(23_000);
  const old = Object.fromEntries(Array.from({ length: 150 }, (_, at) => [String(at), { icon, at }]));
  const cache = withIcons(old, [['new.test', icon]], 200)!;
  expect(JSON.stringify(cache).length).toBeLessThanOrEqual(1_200_000);
  expect(cache['new.test']).toBeDefined();
  expect(cache['0']).toBeUndefined();
  expect(iconKey('FILE://server/shared/path')).toBe('');
});
