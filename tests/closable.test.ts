import { describe, expect, it, vi } from 'vitest';
import { ClosableCache } from '../src/lib/closable';

describe('ClosableCache', () => {
  it('is unknown until the worker answers, then keeps the answer', async () => {
    let answer!: (value: boolean) => void;
    const cache = new ClosableCache(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const pending = cache.refresh();
    expect(cache.closable).toBeUndefined();
    answer(true);
    await pending;
    expect(cache.closable).toBe(true);
  });

  it('asks only once at a time', async () => {
    const ask = vi.fn(async () => false);
    const cache = new ClosableCache(ask);
    await Promise.all([cache.refresh(), cache.refresh()]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('keeps a missing reply (the worker failed) unknown, so the next swipe asks again', async () => {
    const ask = vi.fn<() => Promise<boolean | undefined>>().mockResolvedValueOnce(undefined).mockResolvedValueOnce(false);
    const cache = new ClosableCache(ask);
    await cache.refresh();
    expect(cache.closable).toBeUndefined();
    await cache.refresh();
    expect(cache.closable).toBe(false);
  });

  it('stays unknown after a failed ask and can ask again', async () => {
    const ask = vi.fn<() => Promise<boolean>>().mockRejectedValueOnce(new Error('worker asleep')).mockResolvedValueOnce(true);
    const cache = new ClosableCache(ask);
    await cache.refresh();
    expect(cache.closable).toBeUndefined();
    await cache.refresh();
    expect(cache.closable).toBe(true);
  });
});
