import type { WxtStorageItem } from '@wxt-dev/storage';
import { followValue } from './stored-core';

/**
 * Reactive view of a stored value; call it while a component initialises. `ready` turns true once the first
 * read is done; if the read fails it still does, and the value stays `initial`.
 */
export function stored<T>(item: WxtStorageItem<T, Record<string, unknown>>, initial: T) {
  let value = $state(initial);
  let ready = $state(false);

  $effect(() =>
    followValue(
      item,
      (v) => {
        value = v;
      },
      () => {
        ready = true;
      },
    ),
  );

  return {
    get value() {
      return value;
    },
    get ready() {
      return ready;
    },
  };
}
