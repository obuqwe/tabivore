import { storage, type WxtStorageItem } from '@wxt-dev/storage';
import type { Site, StashedGroup, StashedTab } from './shelf';
import { bookmarkBarId } from './bookmark-roots';
import { withLock } from './lock';
import { STORAGE_SOFT_LIMIT, loadSettings } from './storage';
import { isUntitledLabel } from './t';
import { localBytesInUse } from './storage-bytes';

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

/** Replacing a backup detaches its cards until explicitly opened, or until a new browser session. */
export const detachedGroupsItem = storage.defineItem<string[]>('session:detachedGroups', { fallback: [] });

/** Hosts the user does not want suggested as permanent sites. */
export const dismissedSuggestionsItem = storage.defineItem<string[]>('local:dismissedSuggestions', { fallback: [], version: 1 });

/** Folder ids that are expanded in the bookmarks tree; at first only the bookmarks bar. */
export const bookmarkOpenItem = storage.defineItem<string[]>('local:bookmarkOpen', { fallback: [bookmarkBarId()], version: 1 });

/** stashed group id -> id of the live Chrome tab group it was restored into (cleared on browser restart). */
export const liveGroupsItem = storage.defineItem<Record<string, number>>('session:liveGroups', { fallback: {} });

export const sizeOf = (value: unknown): number => new Blob([JSON.stringify(value)]).size;

/**
 * Refuse a write that would push stored data past the soft limit (unless the user lifted it).
 * Writes that shrink the data always go through, so the user can always make room.
 */
async function assertRoom(item: WxtStorageItem<unknown, Record<string, unknown>>, current: unknown, next: unknown) {
  if (!item.key.startsWith('local:')) return;
  const growth = sizeOf(next) - sizeOf(current);
  await assertGrowth(growth);
}

export async function assertGrowth(growth: number, lifted?: boolean): Promise<void> {
  if (growth <= 0 || (lifted ?? (await loadSettings()).liftStorageLimit)) return;
  if ((await localBytesInUse(true)) + growth > STORAGE_SOFT_LIMIT) {
    throw new Error('storage quota exceeded');
  }
}

/**
 * Read-modify-write one stored value. Held under a lock shared by the service worker and every
 * page, so concurrent updates (a stash from a hotkey while the shelf is edited) are all kept.
 * `skipRoomCheck` is for putting data back (a rollback), which must not be refused for its size.
 */
export function updateItem<T>(
  item: WxtStorageItem<T, Record<string, unknown>>,
  fn: (value: T) => T | Promise<T>,
  options: { skipRoomCheck?: boolean } = {},
): Promise<void> {
  return withLock(item.key, async () => {
    const current = await item.getValue();
    const next = await fn(current);
    if (next === current) return; // the step decided to keep the value as it is: nothing to write
    if (!options.skipRoomCheck) await assertRoom(item, current, next);
    await item.setValue(next);
  });
}

/** What a step of updateShelf decides: the new lists (omitted: unchanged), which to write first, and a result for the caller. */
export interface ShelfChange<R> {
  tabs?: StashedTab[];
  groups?: StashedGroup[];
  /** The list to write first; if the second write fails the first is put back. Default: groups. */
  first?: 'tabs' | 'groups';
  result: R;
}

/**
 * Read both shelf lists and write both in one step, under both locks (always tabs, then groups, so two such
 * steps never wait for each other). The plan is made from what is stored at that moment, never from an earlier
 * read. All or nothing: when the second write is refused, the first is put back.
 */
export function updateShelf<R>(plan: (tabs: StashedTab[], groups: StashedGroup[]) => ShelfChange<R>): Promise<R> {
  return withLock(stashedTabsItem.key, () =>
    withLock(stashedGroupsItem.key, async () => {
      const [tabs, groups] = await Promise.all([stashedTabsItem.getValue(), stashedGroupsItem.getValue()]);
      const change = plan(tabs, groups);
      const writes: Array<{ name: 'tabs' | 'groups'; run: () => Promise<void>; undo: () => Promise<void> }> = [];
      if (change.tabs && change.tabs !== tabs) {
        const next = change.tabs;
        writes.push({
          name: 'tabs',
          run: () => stashedTabsItem.setValue(next),
          undo: () => stashedTabsItem.setValue(tabs),
        });
      }
      if (change.groups && change.groups !== groups) {
        const next = change.groups;
        writes.push({
          name: 'groups',
          run: () => stashedGroupsItem.setValue(next),
          undo: () => stashedGroupsItem.setValue(groups),
        });
      }
      const growth = (change.tabs ? sizeOf(change.tabs) - sizeOf(tabs) : 0)
        + (change.groups ? sizeOf(change.groups) - sizeOf(groups) : 0);
      await assertGrowth(growth);
      const first = change.first ?? 'groups';
      writes.sort((a, b) => (a.name === first ? -1 : 0) - (b.name === first ? -1 : 0));
      const done: typeof writes = [];
      try {
        for (const write of writes) {
          await write.run();
          done.push(write);
        }
      } catch (error) {
        for (const write of done.reverse()) await write.undo().catch(() => {});
        throw error;
      }
      return change.result;
    }),
  );
}
