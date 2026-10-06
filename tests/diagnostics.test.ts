import { describe, expect, it } from 'vitest';
import { buildReport, type DiagnosticsInfo } from '../src/lib/diagnostics';
import { describeError, scrub } from '../src/lib/error-text';

const info = (over: Partial<DiagnosticsInfo> = {}): DiagnosticsInfo => ({
  version: '0.1.0',
  userAgent: 'Mozilla/5.0 (Macintosh) Chrome/140.0',
  browserLanguage: 'ru-RU',
  settings: { language: 'auto', enabled: true, threshold: 180 },
  excludedHostsCount: 2,
  counts: { sites: 3, stashedTabs: 12, stashedGroups: 1 },
  storageBytes: 4096,
  historyPermission: false,
  errors: [],
  gestures: [],
  now: Date.UTC(2026, 9, 5, 18, 30),
  ...over,
});

describe('error text', () => {
  it('takes addresses out, the extension id too', () => {
    expect(scrub('Cannot access https://bank.example/account?id=7 now')).toBe('Cannot access <url> now');
    expect(scrub('at x (chrome-extension://abcdefghijklmnopabcdefghijklmnop/chunks/a.js:1:2)')).toBe('at x (ext:/chunks/a.js:1:2)');
    expect(scrub('file:///Users/me/secret.txt and ftp://h/x')).toBe('<url> and <url>');
    expect(scrub('nothing to hide: 42')).toBe('nothing to hide: 42');
  });

  it('keeps a short scrubbed message and stack of an error, and only a note for anything else', () => {
    const error = new TypeError('failed for https://private.example/p');
    error.stack = `TypeError: failed for https://private.example/p\n    at f (chrome-extension://abcdefghijklmnopabcdefghijklmnop/background.js:10:5)`;
    const d = describeError(error);
    expect(d.message).toBe('TypeError: failed for <url>');
    expect(d.stack).not.toContain('private.example');
    expect(d.stack).toContain('ext:/background.js');
    expect(describeError({ secret: 'title of a page' }).message).toBe('Non-error value was thrown');
    expect(describeError('plain https://x.example text').message).toBe('plain <url> text');
    expect(describeError(new Error('x'.repeat(2000))).message.length).toBeLessThanOrEqual(300);
  });
});

describe('diagnostics report', () => {
  it('says what it is and holds the facts', () => {
    const text = buildReport(info());
    expect(text).toContain('Tabivore diagnostics');
    expect(text).toContain('Contains no web addresses, page titles, notes or quotes.');
    expect(text).toContain('Version: 0.1.0');
    expect(text).toContain('Created: 2026-10-05 18:30Z');
    expect(text).toContain('  threshold: 180');
    expect(text).toContain('excludedHosts: 2 entries');
    expect(text).toContain('3 sites, 12 stashed tabs, 1 stashed groups, 4096 bytes stored');
    expect(text).toContain('History permission: not granted');
    expect(text).toContain('Errors: none recorded');
    expect(text).toContain('Swipe decisions: none recorded');
  });

  it('lists errors oldest first with counts and a short stack', () => {
    const text = buildReport(
      info({
        errors: [
          { at: Date.UTC(2026, 9, 5, 17, 0), where: 'background', message: 'Error: boom', stack: 'Error: boom\n at a\n at b', count: 3 },
          { at: Date.UTC(2026, 9, 5, 18, 0), where: 'newtab', message: 'TypeError: nope', count: 1 },
        ],
      }),
    );
    expect(text).toContain('Errors (2, oldest first):');
    expect(text.indexOf('boom')).toBeLessThan(text.indexOf('nope'));
    expect(text).toContain('[background] x3 Error: boom');
    expect(text).toContain('[newtab] TypeError: nope');
    expect(text).toContain('    at a');
  });
});

describe('swipe trail in the report', () => {
  it('is listed oldest first before the errors, with counts and details', () => {
    const text = buildReport(
      info({
        gestures: [
          { at: Date.UTC(2026, 9, 5, 17, 0), event: 'opened-by-link', detail: 'yes', count: 1 },
          { at: Date.UTC(2026, 9, 5, 17, 1), event: 'cancelled', detail: '41%', count: 3 },
          { at: Date.UTC(2026, 9, 5, 17, 2), event: 'closed', count: 1 },
        ],
        errors: [{ at: Date.UTC(2026, 9, 5, 18, 0), where: 'background', message: 'Error: boom', count: 1 }],
      }),
    );
    expect(text).toContain('Swipe decisions (3, oldest first):');
    expect(text).toContain('opened-by-link (yes)');
    expect(text).toContain('cancelled x3 (41%)');
    expect(text).toContain('17:02Z closed\n');
    expect(text.indexOf('opened-by-link')).toBeLessThan(text.indexOf('closed'));
    expect(text.indexOf('Swipe decisions')).toBeLessThan(text.indexOf('Errors (1'));
  });
});
