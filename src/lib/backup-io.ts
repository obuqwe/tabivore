import type { WxtStorageItem } from '@wxt-dev/storage';
import { backupFileName, buildBackup, mergeBackup, parseBackup, type BackupData } from './backup';
import {
  dismissedSuggestionsItem,
  sitesItem,
  stashedGroupsItem,
  stashedTabsItem,
  liveGroupsItem,
  detachedGroupsItem,
  sizeOf,
  assertGrowth,
} from './shelf-storage';
import { DEFAULT_SETTINGS, loadSettings, settingsItem, type Settings } from './storage';
import { withLock } from './lock';
import { logError } from './error-log';

export type ImportMode = 'merge' | 'replace';

/** Everything the user keeps, as stored right now. */
export async function readAll(): Promise<BackupData> {
  const [sites, stashedTabs, stashedGroups, dismissedSuggestions, settings] = await Promise.all([
    sitesItem.getValue(),
    stashedTabsItem.getValue(),
    stashedGroupsItem.getValue(),
    dismissedSuggestionsItem.getValue(),
    loadSettings(),
  ]);
  return { sites, stashedTabs, stashedGroups, dismissedSuggestions, settings: { ...settings } };
}

export const parseBackupFile = (json: string) => parseBackup(json, { ...DEFAULT_SETTINGS });

/** Hand the current data to the browser as a downloaded file. */
export async function downloadBackup(): Promise<void> {
  const backup = buildBackup(await readAll());
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: backupFileName() });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Lock the same keys as individual edits, in the tabs-before-groups order used by updateShelf. */
export function applyImport(incoming: BackupData, mode: ImportMode): Promise<void> {
  const keys = ['group-sync', stashedTabsItem.key, stashedGroupsItem.key, sitesItem.key, dismissedSuggestionsItem.key, liveGroupsItem.key, settingsItem.key];
  const locked = (index: number): Promise<void> => index === keys.length
    ? writeImport(incoming, mode)
    : withLock(keys[index]!, () => locked(index + 1));
  return locked(0);
}

async function writeImport(incoming: BackupData, mode: ImportMode): Promise<void> {
  const current = await readAll();
  const next = mode === 'merge' ? mergeBackup(current, incoming) : incoming;
  const writes: Array<{ run: () => Promise<void>; undo: () => Promise<void> }> = [];
  let growth = 0;
  function stage<T>(item: WxtStorageItem<T, Record<string, unknown>>, before: T, after: T) {
    if (item.key.startsWith('local:')) growth += sizeOf(after) - sizeOf(before);
    writes.push({ run: () => item.setValue(after), undo: () => item.setValue(before) });
  }
  if (mode === 'replace') {
    stage(settingsItem, await settingsItem.getValue(), { ...DEFAULT_SETTINGS, ...incoming.settings as Partial<Settings> });
    stage(liveGroupsItem, await liveGroupsItem.getValue(), {});
    stage(detachedGroupsItem, await detachedGroupsItem.getValue(), next.stashedGroups.map((group) => group.id));
  }
  stage(sitesItem, current.sites, next.sites);
  stage(stashedTabsItem, current.stashedTabs, next.stashedTabs);
  stage(stashedGroupsItem, current.stashedGroups, next.stashedGroups);
  stage(dismissedSuggestionsItem, current.dismissedSuggestions, next.dismissedSuggestions);
  await assertGrowth(growth, next.settings.liftStorageLimit === true);
  const completed: typeof writes = [];
  try {
    for (const write of writes) {
      await write.run();
      completed.push(write);
    }
  } catch (error) {
    // Every staged write is put back, even when one rollback fails; the caller hears the original error.
    for (const write of completed.reverse()) await write.undo().catch((undoError) => void logError('import-rollback', undoError));
    throw error;
  }
}
