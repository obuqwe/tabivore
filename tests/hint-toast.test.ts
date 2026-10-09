import { describe, expect, it } from 'vitest';
import { HINT_COOLDOWN_MS, hintDue } from '../src/lib/hint-toast';

describe('hintDue', () => {
  it('shows the first time, then waits out the cooldown', () => {
    expect(hintDue(undefined, 1000)).toBe(true);
    expect(hintDue(1000, 1000 + HINT_COOLDOWN_MS - 1)).toBe(false);
    expect(hintDue(1000, 1000 + HINT_COOLDOWN_MS)).toBe(true);
  });
});
