import { describe, expect, it, vi } from 'vitest';
import { STASHED_MS, armReveal, closeDelayAfterStash } from '../src/lib/motion';

describe('closeDelayAfterStash', () => {
  it('lets the on-page confirmation play before the tab closes', () => {
    const delay = closeDelayAfterStash(true);
    expect(delay).toBeGreaterThan(0);
    expect(delay).toBeLessThanOrEqual(STASHED_MS);
  });

  it('does not wait when the page showed nothing', () => {
    expect(closeDelayAfterStash(false)).toBe(0);
  });
});

it('restores the original inline styles after overlapping hidden reveals', () => {
  vi.useFakeTimers();
  const style = { opacity: '0.9', transform: 'scale(2)' };
  const doc = Object.assign(new EventTarget(), { documentElement: { style }, visibilityState: 'hidden' });
  vi.stubGlobal('document', doc);
  try {
    armReveal();
    armReveal();
    vi.runAllTimers();
    expect(style).toEqual({ opacity: '0.9', transform: 'scale(2)' });
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
