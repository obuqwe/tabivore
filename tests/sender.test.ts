import { describe, expect, it } from 'vitest';
import { isHostExcluded } from '../src/lib/excluded-host';
import { isOwnPage } from '../src/lib/sender';

const base = 'chrome-extension://abc/';

describe('isOwnPage', () => {
  it('accepts our own pages', () => {
    expect(isOwnPage({ id: 'abc', url: `${base}newtab.html` }, 'abc', base)).toBe(true);
  });

  it('refuses a content script: same extension id, but the page\'s address', () => {
    expect(isOwnPage({ id: 'abc', url: 'https://evil.example/' }, 'abc', base)).toBe(false);
  });

  it('refuses another extension, even with an address that looks alike', () => {
    expect(isOwnPage({ id: 'xyz', url: `${base}newtab.html` }, 'abc', base)).toBe(false);
    expect(isOwnPage({ id: 'abc', url: 'chrome-extension://abcd/x.html' }, 'abc', base)).toBe(false);
  });

  it('refuses a sender without an address', () => {
    expect(isOwnPage({ id: 'abc' }, 'abc', base)).toBe(false);
  });
});

describe('isHostExcluded', () => {
  it('matches the host itself and its subdomains', () => {
    expect(isHostExcluded('example.com', ['example.com'])).toBe(true);
    expect(isHostExcluded('www.example.com', ['example.com'])).toBe(true);
    expect(isHostExcluded('a.b.example.com', ['example.com'])).toBe(true);
  });

  it('does not match a different site that merely ends the same way', () => {
    expect(isHostExcluded('notexample.com', ['example.com'])).toBe(false);
    expect(isHostExcluded('example.com.evil.io', ['example.com'])).toBe(false);
    expect(isHostExcluded('example.com', ['www.example.com'])).toBe(false);
  });

  it('ignores case, a trailing dot and empty entries', () => {
    expect(isHostExcluded('WWW.Example.com.', ['Example.COM'])).toBe(true);
    expect(isHostExcluded('example.com', ['', ' '])).toBe(false);
    expect(isHostExcluded('example.com', [])).toBe(false);
  });
});
