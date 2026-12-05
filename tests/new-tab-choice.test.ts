import { describe, expect, it, vi } from 'vitest';
import { hasShelfParam, mountWhenEnabled, newTabAction } from '../src/lib/new-tab-choice';

describe('newTabAction', () => {
  it('shows the shelf while the setting is on', () => {
    expect(newTabAction('', true, false)).toBe('shelf');
    expect(newTabAction('', true, true)).toBe('shelf');
  });

  it('hands a new tab to the browser, or leaves it empty in Firefox, when the setting is off', () => {
    expect(newTabAction('', false, false)).toBe('browser');
    expect(newTabAction('', false, true)).toBe('blank');
  });

  it('keeps the shelf when it was opened on purpose', () => {
    expect(newTabAction('?shelf', false, false)).toBe('shelf');
    expect(newTabAction('?shelf=', false, true)).toBe('shelf');
    expect(newTabAction('?other', false, false)).toBe('browser');
  });
});

describe('hasShelfParam', () => {
  it('reads the query, not the hash or the path', () => {
    expect(hasShelfParam('chrome-extension://id/newtab.html?shelf')).toBe(true);
    expect(hasShelfParam('chrome-extension://id/newtab.html?a=1&shelf#x')).toBe(true);
    expect(hasShelfParam('chrome-extension://id/newtab.html')).toBe(false);
    expect(hasShelfParam('chrome-extension://id/newtab.html#?shelf')).toBe(false);
    expect(hasShelfParam('chrome://newtab/')).toBe(false);
  });
});

it('mounts a blank Firefox tab when enabled, once even if the initial read arrives later', async () => {
  const mount = vi.fn();
  const stop = vi.fn();
  let notify!: (value: { showShelfOnNewTab: boolean }) => void;
  mountWhenEnabled({ getValue: async () => ({ showShelfOnNewTab: false }), watch(cb) { notify = cb; return stop; } }, mount);
  notify({ showShelfOnNewTab: true });
  await Promise.resolve();
  expect(stop).toHaveBeenCalledOnce();
  expect(mount).toHaveBeenCalledOnce();
});
