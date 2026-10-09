import { storage, type WxtStorageItem } from '@wxt-dev/storage';
import type { Site, StashedGroup, StashedTab } from './shelf';
import { withLock } from './lock';
import { STORAGE_SOFT_LIMIT, loadSettings } from './storage';
import { isUntitledLabel } from './t';

export const sitesItem = storage.defineItem<Site[]>('local:sites', { fallback: [], version: 1 });
export const stashedTabsItem = storage.defineItem<StashedTab[]>('local:stashedTabs', {
  fallback: [],
  version: 2,
  migrations: {
    // v1 had one quote and one note per tab; they become one annotation, the pair they were.
    2: (tabs: Array<StashedTab & { quote?: string; note?: string }>): StashedTab[] =>
      tabs.map(({ quote, note, ...tab }) => (quote || note ? { ...tab, annotations: [{ ...(quote ? { quote } : {}), ...(note ? { note } : {}) }] } : tab)),
  },
});
export const stashedGroupsItem = storage.defineItem<StashedGroup[]>('local:stashedGroups', {
  fallback: [],
  version: 2,
  migrations: {
    // v1 saved the word "Untitled" (in the language of that day) as the title of an unnamed group.
    2: (groups: StashedGroup[]) => groups.map((g) => (isUntitledLabel(g.title) ? { ...g, title: '' } : g)),
  },
});

/** Hosts the user does not want suggested as permanent sites. */
export const dismissedSuggestionsItem = storage.defineItem<string[]>('local:dismissedSuggestions', { fallback: [], version: 1 });

/** Folder ids that are expanded in the bookmarks tree ("1" is the bookmarks bar). */
export const bookmarkOpenItem = storage.defineItem<string[]>('local:bookmarkOpen', { fallback: ['1'], version: 1 });

/** stashed group id -> id of the live Chrome tab group it was restored into (cleared on browser restart). */
export const liveGroupsItem = storage.defineItem<Record<string, number>>('session:liveGroups', { fallback: {} });

const sizeOf = (value: unknown): number => new Blob([JSON.stringify(value)]).size;

/**
 * Refuse a write that would push stored data past the soft limit (unless the user lifted it).
 * Writes that shrink the data always go through, so the user can always make room.
 */
async function assertRoom(item: WxtStorageItem<unknown, Record<string, unknown>>, current: unknown, next: unknown) {
  if (!item.key.startsWith('local:')) return;
  const growth = sizeOf(next) - sizeOf(current);
  if (growth <= 0 || (await loadSettings()).liftStorageLimit) return;
  if ((await chrome.storage.local.getBytesInUse()) + growth > STORAGE_SOFT_LIMIT) {
    throw new Error('storage quota exceeded');
  }
}

/**
 * Read-modify-write one stored value. Held under a lock shared by the service worker and every
 * page, so concurrent updates (a stash from a hotkey while the shelf is edited) are all kept.
 */
export function updateItem<T>(item: WxtStorageItem<T, Record<string, unknown>>, fn: (value: T) => T): Promise<void> {
  return withLock(item.key, async () => {
    const current = await item.getValue();
    const next = fn(current);
    await assertRoom(item, current, next);
    await item.setValue(next);
  });
}
