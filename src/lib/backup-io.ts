import type { WxtStorageItem } from '@wxt-dev/storage';
import { backupFileName, buildBackup, mergeDismissed, mergeGroups, mergeSites, mergeTabs, parseBackup, type BackupData } from './backup';
import {
  dismissedSuggestionsItem,
  sitesItem,
  stashedGroupsItem,
  stashedTabsItem,
  updateItem,
} from './shelf-storage';
import { DEFAULT_SETTINGS, loadSettings, updateSettings, type Settings } from './storage';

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

/**
 * Write the file's data. All or nothing: if a write is refused (storage full), what was already written is
 * put back, so a failed import leaves the data as it was. Each list is read, merged and written under its
 * own lock (a stash from a hotkey meanwhile is kept, not overwritten by an older copy). Data first, then
 * the settings, which are the last write and so need no rollback of their own.
 */
export async function applyImport(incoming: BackupData, mode: ImportMode): Promise<void> {
  const rollback: (() => Promise<void>)[] = [];

  async function write<T>(item: WxtStorageItem<T, Record<string, unknown>>, combine: (current: T) => T): Promise<void> {
    let before: { value: T } | undefined;
    await updateItem(item, (current) => {
      before = { value: current };
      return combine(current);
    });
    const saved = before;
    if (saved) rollback.push(() => updateItem(item, () => saved.value, { skipRoomCheck: true }));
  }

  const merge = mode === 'merge';
  const settingsBefore = await loadSettings();
  try {
    await write(sitesItem, (cur) => (merge ? mergeSites(cur, incoming.sites) : incoming.sites));
    await write(stashedTabsItem, (cur) => (merge ? mergeTabs(cur, incoming.stashedTabs) : incoming.stashedTabs));
    await write(stashedGroupsItem, (cur) => (merge ? mergeGroups(cur, incoming.stashedGroups) : incoming.stashedGroups));
    await write(dismissedSuggestionsItem, (cur) => (merge ? mergeDismissed(cur, incoming.dismissedSuggestions) : incoming.dismissedSuggestions));
    if (!merge) {
      const patch = incoming.settings as Partial<Settings>;
      try {
        await updateSettings(patch);
      } catch (error) {
        // a single write: nothing of the settings is written; restore the keys in case it was
        await updateSettings(Object.fromEntries(Object.keys(patch).map((k) => [k, settingsBefore[k as keyof Settings]])) as Partial<Settings>).catch(() => {});
        throw error;
      }
    }
  } catch (error) {
    for (const undo of rollback.reverse()) await undo().catch(() => {});
    throw error;
  }
}
