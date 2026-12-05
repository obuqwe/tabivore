import { storage } from '@wxt-dev/storage';
import { DEFAULT_GESTURE_CONFIG } from './gesture';
import { withLock } from './lock';
import type { ThemePref } from './color-scheme';
import type { LanguagePref, TimeFormatPref } from './t';
import type { ShelfDensity } from './density';
import { DEFAULT_LAYOUT, type Layout } from './layout';

export type { ThemePref };
export { SHELF_DENSITIES, cleanDensity, type ShelfDensity } from './density';

export interface Settings {
  /** "auto" follows the browser's language. */
  language: LanguagePref;
  /** "auto" follows the system's day/night setting. */
  theme: ThemePref;
  timeFormat: TimeFormatPref;
  enabled: boolean;
  /** Accumulated horizontal px needed to close the tab. */
  threshold: number;
  /** Flip the swipe direction (macOS "natural scrolling" turned off). */
  invertDirection: boolean;
  /** Hostnames where the swipe never closes the tab. */
  excludedHosts: string[];
  /** Put tabs nobody looked at for `autoArchiveAfterHours` on the shelf and close them. */
  autoArchive: boolean;
  autoArchiveAfterHours: number;
  /** Do not cap the data this extension stores at STORAGE_SOFT_LIMIT. */
  liftStorageLimit: boolean;
  /** Close a tab (or group) after putting it on the shelf, to free its memory. */
  closeAfterStash: boolean;
  /** While a saved group is open, its card on the shelf follows its tabs, name and color. */
  syncGroups: boolean;
  /** A click on the toolbar icon puts the current tab on the shelf; off, it opens these settings. */
  stashOnIconClick: boolean;
  /** Our page opens in every new tab; off, the browser's own new tab page does (an empty page in Firefox). */
  showShelfOnNewTab: boolean;
  /** How much of each entry on the shelf is shown: one line, the usual lines, or with quotes and notes. */
  shelfDensity: ShelfDensity;
  /** Which blocks the new tab page shows and in which column or row above the columns. */
  layout: Layout;
}

/**
 * How much the extension may store unless the user lifts the limit. The manifest holds
 * `unlimitedStorage` (it cannot be made optional), so Chrome itself never refuses a write;
 * this is the limit we enforce ourselves.
 */
export const STORAGE_SOFT_LIMIT = 10 * 1024 * 1024;

export const DEFAULT_SETTINGS: Settings = {
  language: 'auto',
  theme: 'auto',
  timeFormat: 'auto',
  enabled: true,
  threshold: DEFAULT_GESTURE_CONFIG.threshold,
  invertDirection: false,
  excludedHosts: [],
  autoArchive: false,
  autoArchiveAfterHours: 12,
  liftStorageLimit: false,
  closeAfterStash: false,
  syncGroups: true,
  stashOnIconClick: true,
  showShelfOnNewTab: true,
  shelfDensity: 'standard',
  layout: DEFAULT_LAYOUT,
};

export const settingsItem = storage.defineItem<Partial<Settings>>('local:settings', {
  fallback: {},
  version: 1,
});

/** Stored settings merged over the defaults, so new fields never come back undefined. */
export async function loadSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...(await settingsItem.getValue()) };
}

/** Merge into what is stored, so the popup and options page never overwrite each other's fields. */
export function updateSettings(patch: Partial<Settings>): Promise<void> {
  return withLock(settingsItem.key, async () => {
    await settingsItem.setValue({ ...(await settingsItem.getValue()), ...patch });
  });
}

export function watchSettings(cb: (settings: Settings) => void): () => void {
  return settingsItem.watch((value) => cb({ ...DEFAULT_SETTINGS, ...value }));
}
