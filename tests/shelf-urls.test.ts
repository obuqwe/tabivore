import { describe, expect, it } from 'vitest';
import { isGroupColor, isStashableUrl, looksLikeUrl, normalizeLinkUrl, normalizeUrl, searchTarget } from '../src/lib/shelf';

describe('normalizeUrl', () => {
  it('uses http for local names and addresses, https for the rest', () => {
    expect(normalizeUrl('localhost')).toBe('http://localhost/');
    expect(normalizeUrl('localhost:3000/app')).toBe('http://localhost:3000/app');
    expect(normalizeUrl('192.168.0.1:8080')).toBe('http://192.168.0.1:8080/');
    expect(normalizeUrl('nas.local')).toBe('http://nas.local/');
    expect(normalizeUrl('[::1]:3000')).toBe('http://[::1]:3000/');
    expect(normalizeUrl('github.com')).toBe('https://github.com/');
    expect(normalizeUrl('https://localhost:8443/')).toBe('https://localhost:8443/'); // what is written stays
  });

  it('takes a single-label host only with an explicit scheme', () => {
    expect(normalizeUrl('http://intranet/')).toBe('http://intranet/');
    expect(normalizeUrl('https://wiki')).toBe('https://wiki/');
    expect(normalizeUrl('http://[::1]/')).toBe('http://[::1]/');
    expect(normalizeUrl('intranet')).toBeUndefined();
  });

  it('refuses other schemes, and does not turn them into hosts', () => {
    for (const text of ['file:///etc/hosts', 'chrome://settings', 'about:blank', 'mailto:me@example.com', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com/']) {
      expect(normalizeUrl(text), text).toBeUndefined();
    }
  });

  it('drops credentials from the saved address', () => {
    expect(normalizeUrl('https://user:secret@example.com/path')).toBe('https://example.com/path');
    expect(normalizeUrl('http://me@example.com')).toBe('http://example.com/');
    expect(normalizeUrl('me@example.com')).toBeUndefined(); // an e-mail address, not a site
  });

  it('accepts non-Latin domains', () => {
    expect(normalizeUrl('пример.рф')).toBe('https://xn--e1afmkfd.xn--p1ai/');
    expect(normalizeUrl('例え.jp')).toMatch(/^https:\/\/xn--.*\.jp\/$/);
  });

  it('does not take file names for domains', () => {
    for (const text of ['README.md', 'main.py', 'index.html', 'run.sh', 'lib.rs', 'notes.txt', 'v1.2', '3.14', 'e.g']) {
      expect(normalizeUrl(text), text).toBeUndefined();
      expect(looksLikeUrl(text), text).toBe(false);
    }
    // with a scheme the user has said it is an address
    expect(normalizeUrl('https://example.md/')).toBe('https://example.md/');
  });
});

describe('looksLikeUrl', () => {
  it('keeps telling addresses from queries', () => {
    expect(looksLikeUrl('github.com/foo')).toBe(true);
    expect(looksLikeUrl('http://intranet/')).toBe(true);
    expect(looksLikeUrl('пример.рф')).toBe(true);
    expect(looksLikeUrl('localhost:8080')).toBe(true);
    expect(looksLikeUrl('site:example.com')).toBe(false);
    expect(looksLikeUrl('https://x.dev and more')).toBe(false);
  });
});

describe('searchTarget', () => {
  it('opens web addresses, and browser pages through the tabs API', () => {
    expect(searchTarget('github.com')).toEqual({ kind: 'web', url: 'https://github.com/' });
    expect(searchTarget('file:///Users/me/a.txt')).toEqual({ kind: 'browser', url: 'file:///Users/me/a.txt' });
    expect(searchTarget('chrome://settings')).toEqual({ kind: 'browser', url: 'chrome://settings' });
    expect(searchTarget('about:blank')).toEqual({ kind: 'browser', url: 'about:blank' });
  });

  it('never sends an address with a scheme to the search engine, and refuses scripts', () => {
    expect(searchTarget('javascript:alert(1)')).toEqual({ kind: 'blocked' });
    expect(searchTarget('mailto:me@example.com')).toEqual({ kind: 'blocked' });
    expect(searchTarget('foo://bar')).toEqual({ kind: 'blocked' });
    expect(searchTarget('http://')).toEqual({ kind: 'blocked' });
  });

  it('searches for everything else, operators and sentences included', () => {
    expect(searchTarget('site:example.com')).toEqual({ kind: 'search', text: 'site:example.com' });
    expect(searchTarget('how to brew tea')).toEqual({ kind: 'search', text: 'how to brew tea' });
    expect(searchTarget('main.py')).toEqual({ kind: 'search', text: 'main.py' });
  });
});

describe('addresses of shelf links', () => {
  it('accepts file:// and ftp:// as isStashableUrl does', () => {
    expect(normalizeLinkUrl('file:///Users/me/a.pdf')).toBe('file:///Users/me/a.pdf');
    expect(normalizeLinkUrl('ftp://files.example.com/pub')).toBe('ftp://files.example.com/pub');
    expect(normalizeLinkUrl('github.com')).toBe('https://github.com/');
    expect(normalizeLinkUrl('javascript:alert(1)')).toBeUndefined();
    expect(normalizeLinkUrl('chrome://settings')).toBeUndefined();
    for (const text of ['file:///a', 'ftp://a.b/', 'https://a.b/']) expect(isStashableUrl(normalizeLinkUrl(text))).toBe(true);
  });

  it('isStashableUrl wants the scheme followed by //', () => {
    expect(isStashableUrl('file:///a')).toBe(true);
    expect(isStashableUrl('https://a.b/')).toBe(true);
    expect(isStashableUrl('https:foo')).toBe(false);
    expect(isStashableUrl('file:foo')).toBe(false);
    expect(isStashableUrl('chrome://settings')).toBe(false);
    expect(isStashableUrl(undefined)).toBe(false);
  });
});

describe('isGroupColor', () => {
  it('knows only the colors, not what every object inherits', () => {
    expect(isGroupColor('blue')).toBe(true);
    for (const text of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'magenta', '']) expect(isGroupColor(text), text).toBe(false);
  });
});

it.each(['https://', 'https:// foo', 'ftp://', 'https://a.test/line\nbreak'])('rejects malformed shelf address %j', (url) => {
  expect(isStashableUrl(url)).toBe(false);
});
