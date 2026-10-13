import { describe, expect, it } from 'vitest';
import { quietly } from '../src/lib/quietly';

describe('quietly', () => {
  it('runs the call', () => {
    let called = false;
    quietly(() => (called = true));
    expect(called).toBe(true);
  });

  it('does not let a call that throws at once stop the caller (invalidated extension context)', () => {
    expect(() =>
      quietly(() => {
        throw new Error('Extension context invalidated.');
      }),
    ).not.toThrow();
  });

  it('swallows a rejected promise', async () => {
    expect(() => quietly(() => Promise.reject(new Error('no receiver')))).not.toThrow();
    await new Promise((r) => setTimeout(r, 0)); // an unhandled rejection would fail the run
  });
});
