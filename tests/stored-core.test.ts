import { describe, expect, it, vi } from 'vitest';
import { followValue } from '../src/lib/stored-core';

function source<T>(read: () => Promise<T>) {
  let listener: ((value: T) => void) | undefined;
  return {
    getValue: read,
    watch: (cb: (value: T) => void) => {
      listener = cb;
      return () => (listener = undefined);
    },
    emit: (value: T) => listener?.(value),
    listening: () => listener !== undefined,
  };
}

describe('followValue', () => {
  it('gives the first read, then the changes, and marks ready', async () => {
    const src = source(async () => 1);
    const seen: number[] = [];
    const ready = vi.fn();
    followValue(src, (v) => seen.push(v), ready);
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toEqual([1]);
    expect(ready).toHaveBeenCalledOnce();
    src.emit(2);
    expect(seen).toEqual([1, 2]);
  });

  it('a late first read does not overwrite a change that arrived before it', async () => {
    let resolve!: (v: number) => void;
    const src = source(() => new Promise<number>((r) => (resolve = r)));
    const seen: number[] = [];
    const ready = vi.fn();
    followValue(src, (v) => seen.push(v), ready);
    src.emit(5);
    resolve(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toEqual([5]);
    expect(ready).toHaveBeenCalledOnce();
  });

  it('a failed read still marks ready, and keeps the caller fallback', async () => {
    const src = source<number>(() => Promise.reject(new Error('boom')));
    const seen: number[] = [];
    const ready = vi.fn();
    const failed = vi.fn();
    followValue(src, (v) => seen.push(v), ready, failed);
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([]);
    expect(ready).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledOnce();
  });

  it('stops everything when disposed', async () => {
    let resolve!: (v: number) => void;
    const src = source(() => new Promise<number>((r) => (resolve = r)));
    const seen: number[] = [];
    const ready = vi.fn();
    const stop = followValue(src, (v) => seen.push(v), ready);
    stop();
    expect(src.listening()).toBe(false);
    resolve(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toEqual([]);
    expect(ready).not.toHaveBeenCalled();
  });
});
