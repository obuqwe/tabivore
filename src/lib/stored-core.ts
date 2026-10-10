/** Load a value and then follow changes, without letting the late first read overwrite a newer change. */
export interface ValueSource<T> {
  getValue(): Promise<T>;
  watch(cb: (value: T) => void): () => void;
}

/**
 * `onValue` gets the first read, unless a change was already delivered by then (that one is newer), and
 * every change after. `onReady` fires once the first read has settled, also when it failed (the caller
 * keeps its fallback). Returns the function that stops everything.
 */
export function followValue<T>(source: ValueSource<T>, onValue: (value: T) => void, onReady: () => void, onError?: (error: unknown) => void): () => void {
  let alive = true;
  let changed = false;
  source.getValue().then(
    (value) => {
      if (!alive) return;
      if (!changed) onValue(value);
      onReady();
    },
    (error) => {
      if (!alive) return;
      onError?.(error);
      onReady();
    },
  );
  const unwatch = source.watch((value) => {
    changed = true;
    onValue(value);
  });
  return () => {
    alive = false;
    unwatch();
  };
}
