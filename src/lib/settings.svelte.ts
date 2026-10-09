import { DEFAULT_SETTINGS, loadSettings, watchSettings, type Settings } from './storage';

/** Reactive view of one setting; call it while a component initialises. */
export function useSetting<K extends keyof Settings>(key: K): { readonly value: Settings[K] } {
  let value = $state<Settings[K]>(DEFAULT_SETTINGS[key]);

  $effect(() => {
    let alive = true;
    void loadSettings().then((settings) => {
      if (alive) value = settings[key];
    });
    const unwatch = watchSettings((settings) => {
      value = settings[key];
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
  };
}
