import { followValue } from './stored-core';
import { DEFAULT_SETTINGS, loadSettings, watchSettings, type Settings } from './storage';

/** Reactive view of one setting; call it while a component initialises. A failed read leaves the default. */
export function useSetting<K extends keyof Settings>(key: K): { readonly value: Settings[K] } {
  let value = $state<Settings[K]>(DEFAULT_SETTINGS[key]);

  $effect(() =>
    followValue<Settings>(
      { getValue: loadSettings, watch: watchSettings },
      (settings) => {
        value = settings[key];
      },
      () => {},
    ),
  );

  return {
    get value() {
      return value;
    },
  };
}
