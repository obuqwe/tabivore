import { describe, expect, it } from 'vitest';
import { withLock, withQueue } from '../src/lib/lock';

/** A stored list that is slow to read and write, like chrome.storage. */
function fakeStore() {
  let data: string[] = [];
  const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
  return {
    async add(name: string, run: <T>(fn: () => Promise<T>) => Promise<T>) {
      await run(async () => {
        const current = data;
        await pause();
        data = [...current, name];
        await pause();
      });
    },
    get data() {
      return data;
    },
  };
}

describe('read-modify-write under a lock', () => {
  it('loses an update without it (the failure this guards against)', async () => {
    const store = fakeStore();
    await Promise.all([store.add('A', (fn) => fn()), store.add('B', (fn) => fn())]);
    expect(store.data).toHaveLength(1);
  });

  it('keeps both updates with the shared lock', async () => {
    const store = fakeStore();
    await Promise.all([store.add('A', (fn) => withLock('list', fn)), store.add('B', (fn) => withLock('list', fn))]);
    expect([...store.data].sort()).toEqual(['A', 'B']);
  });

  it('keeps both updates in the fallback queue', async () => {
    const store = fakeStore();
    await Promise.all([store.add('A', (fn) => withQueue('list', fn)), store.add('B', (fn) => withQueue('list', fn))]);
    expect([...store.data].sort()).toEqual(['A', 'B']);
  });

  it('does not block other names, and a failure does not jam the queue', async () => {
    await expect(withLock('x', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(withLock('x', async () => 1)).resolves.toBe(1);
    await expect(withQueue('y', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(withQueue('y', async () => 2)).resolves.toBe(2);
  });
});
