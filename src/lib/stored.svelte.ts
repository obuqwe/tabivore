import type { WxtStorageItem } from '@wxt-dev/storage';

/** Reactive view of a stored value; call it while a component initialises. */
export function stored<T>(item: WxtStorageItem<T, Record<string, unknown>>, initial: T) {
  let value = $state(initial);
  let ready = $state(false);

  $effect(() => {
    let alive = true;
    void item.getValue().then((v) => {
      if (!alive) return;
      value = v;
      ready = true;
    });
    const unwatch = item.watch((v) => {
      value = v;
    });
    return () => {
      alive = false;
      unwatch();
    };
  });

  return {
    get value() {
      return value;
    },
    get ready() {
      return ready;
    },
  };
}
