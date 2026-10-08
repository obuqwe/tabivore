import { describe, expect, it } from 'vitest';
import { STASHED_MS, closeDelayAfterStash } from '../src/lib/motion';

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
