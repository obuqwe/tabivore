/**
 * Run `fn` while holding the named lock. The service worker and every extension page share the
 * browser's lock manager, so two read-modify-write cycles on the same stored value never interleave
 * (a plain promise queue only protects the context it lives in).
 */
export function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(`tabivore:${name}`, fn) as Promise<T>;
  return queued(name, fn);
}

// Fallback for a context without the Web Locks API: still orders writes made from one context.
const queues = new Map<string, Promise<unknown>>();
function queued<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const run = (queues.get(name) ?? Promise.resolve()).then(fn);
  queues.set(name, run.catch(() => {}));
  return run;
}

/** Exposed for tests: the fallback path. */
export const withQueue = queued;
