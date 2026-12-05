import { describe, expect, it } from 'vitest';
import { describeError, scrub } from '../src/lib/error-text';
import { buildReport } from '../src/lib/diagnostics';

const EXT = 'a'.repeat(32);

describe('scrub', () => {
  it('removes every kind of address', () => {
    const texts = [
      'Failed to fetch https://example.com/a/b?token=1',
      'blocked data:text/html;base64,AAAA here',
      'cannot open mailto:me@example.com now',
      'went to about:blank and javascript:alert(1)',
      'tab at github.com/user/repo failed',
      'host example.org. is down',
      'host localhost:3000/path',
      'file /Users/me/secret/file.txt',
      'sent to me@example.com',
      'at 192.168.0.1:8080/x',
    ];
    for (const text of texts) {
      const out = scrub(text);
      expect(out, text).not.toMatch(/example|github|user\/repo|AAAA|alert|secret|192\.168|me@|localhost|about:/);
    }
  });

  it('keeps what helps to find a bug', () => {
    expect(scrub(`at fn (chrome-extension://${EXT}/chunks/app.js:10:5)`)).toBe('at fn (ext:/chunks/app.js:10:5)');
    expect(scrub('TypeError: Cannot read properties of undefined (reading \'tabs\')')).toContain('TypeError: Cannot read');
    expect(scrub('chrome.tabs.query failed on line:5')).toBe('chrome.tabs.query failed on line:5');
    expect(scrub('at Object.save (https://x.test/a.js:1:1)')).toBe('at Object.save (<url>)');
    expect(scrub('at Foo.bar (ext:/a.js:1:2)')).toBe('at Foo.bar (ext:/a.js:1:2)');
  });

  it('is safe to run twice', () => {
    const once = scrub('x https://a.com/b mailto:q@w.er');
    expect(scrub(once)).toBe(once);
  });
});

describe('describeError', () => {
  it('scrubs the message and the stack', () => {
    const e = new Error('cannot load https://secret.example/p and data:text/plain,hi');
    e.stack = 'Error: x\n    at f (https://secret.example/a.js:1:1)';
    const out = describeError(e);
    expect(JSON.stringify(out)).not.toContain('secret');
    expect(JSON.stringify(out)).not.toContain('data:');
  });
});

describe('report', () => {
  it('scrubs errors stored before the rule got stricter', () => {
    const report = buildReport({
      version: '1',
      userAgent: 'UA',
      browserLanguage: 'en',
      settings: {},
      excludedHostsCount: 0,
      counts: { sites: 0, stashedTabs: 0, stashedGroups: 0 },
      storageBytes: 0,
      historyPermission: false,
      errors: [{ at: 0, where: 'newtab', message: 'failed for private.example/page', count: 1, stack: 'at f (mailto:a@b.cc)' }],
      gestures: [],
      now: 0,
    });
    expect(report).not.toContain('private.example');
    expect(report).not.toContain('mailto');
  });
});

it('keeps script locations in Firefox stack frames and removes the installation UUID', () => {
  expect(scrub('save@moz-extension://ffe29130-2176-4086-832f-02cdf66e1aec/chunks/save.js:12:8')).toBe('save@ext:/chunks/save.js:12:8');
});

it('keeps nested and async-generator Firefox frames', () => {
  const uuid = 'ffe29130-2176-4086-832f-02cdf66e1aec';
  expect(scrub(`main/closeTab@moz-extension://${uuid}/content-scripts/swipe.js:75:12`)).toBe('main/closeTab@ext:/content-scripts/swipe.js:75:12');
  expect(scrub(`async*run@moz-extension://${uuid}/background.js:3:1`)).toBe('async*run@ext:/background.js:3:1');
  expect(scrub('main/closeTab@https://secret.example/a.js:1:1')).not.toContain('secret');
});
