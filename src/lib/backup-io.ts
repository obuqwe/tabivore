import { backupFileName, buildBackup, mergeBackup, parseBackup, type BackupData } from './backup';
import {
  dismissedSuggestionsItem,
  sitesItem,
  stashedGroupsItem,
  stashedTabsItem,
  updateItem,
} from './shelf-storage';
import { DEFAULT_SETTINGS, loadSettings, updateSettings } from './storage';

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
 * Write the file's data. All or nothing: if a write is refused (storage full), what was
 * already written is put back, so a failed import leaves the data as it was.
 */
export async function applyImport(incoming: BackupData, mode: ImportMode): Promise<void> {
  const before = await readAll();
  const next = mode === 'merge' ? mergeBackup(before, incoming) : incoming;
  const done: (() => Promise<void>)[] = [];
  try {
    await updateItem(sitesItem, () => next.sites);
    done.push(() => sitesItem.setValue(before.sites));
    await updateItem(stashedTabsItem, () => next.stashedTabs);
    done.push(() => stashedTabsItem.setValue(before.stashedTabs));
    await updateItem(stashedGroupsItem, () => next.stashedGroups);
    done.push(() => stashedGroupsItem.setValue(before.stashedGroups));
    await updateItem(dismissedSuggestionsItem, () => next.dismissedSuggestions);
    if (mode === 'replace') await updateSettings(next.settings);
  } catch (error) {
    for (const undo of done.reverse()) await undo().catch(() => {});
    throw error;
  }
}
