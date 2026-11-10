/**
 * Automatic daily backup into a folder the user picked.
 *
 * Why a folder handle and not the downloads API: the folder is the user's choice (a synced one, a disk),
 * old files can be removed, and no permission is added to the manifest. The price is that the browser may
 * ask again before it lets the background write: then the status turns to "needs-access" and one click on a
 * button (a user gesture is required) restores it. Nothing is written while the browser is closed; a missed
 * day is made up on the next hourly check after the start.
 */
import { storage } from '@wxt-dev/storage';
import { buildBackup } from './backup';
import { isBackupDue, writeBackupFile, type AutoBackupState, type AutoBackupStatus, type FolderHandle } from './auto-backup-core';
import { readAll } from './backup-io';
import { logError } from './error-log';
import { withLock } from './lock';

export const AUTO_BACKUP_ALARM = 'auto-backup';
/** The check runs every hour and writes at most one file a calendar day. */
export const AUTO_BACKUP_CHECK_MINUTES = 60;

export const DEFAULT_AUTO_BACKUP: AutoBackupState = { enabled: false, folderName: '', status: 'ok' };

export const autoBackupItem = storage.defineItem<AutoBackupState>('local:autoBackup', {
  fallback: DEFAULT_AUTO_BACKUP,
  version: 1,
});

/** Merge into the stored state under a lock: the page and the worker both write it. */
export function patchAutoBackup(patch: Partial<AutoBackupState>): Promise<AutoBackupState> {
  return withLock(autoBackupItem.key, async () => {
    const next = { ...(await autoBackupItem.getValue()), ...patch };
    await autoBackupItem.setValue(next);
    return next;
  });
}

// ---- the folder handle (kept in IndexedDB: handles can be stored, they cannot go to chrome.storage) -------

const DB_NAME = 'tabivore-backup';
const STORE = 'handles';
const KEY = 'folder';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export const saveFolder = (handle: FolderHandle): Promise<unknown> => withStore('readwrite', (s) => s.put(handle, KEY));
export const loadFolder = (): Promise<FolderHandle | undefined> => withStore('readonly', (s) => s.get(KEY));
export const forgetFolder = (): Promise<unknown> => withStore('readwrite', (s) => s.delete(KEY));

export type AutoBackupResult = 'skipped' | AutoBackupStatus;

/**
 * Make today's backup if it is due (or always with `force`). Never throws: the outcome is in the stored state.
 * "needs-access" means the browser wants a user gesture before the folder may be written again.
 */
export async function runAutoBackup(options: { now?: number; force?: boolean } = {}): Promise<AutoBackupResult> {
  const now = options.now ?? Date.now();
  const state = await autoBackupItem.getValue();
  if (!state.enabled) return 'skipped';
  if (!options.force && !isBackupDue(state, now)) return 'skipped';
  try {
    const dir = await loadFolder();
    if (!dir || (await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      await patchAutoBackup({ status: 'needs-access', error: undefined });
      return 'needs-access';
    }
    const json = JSON.stringify(buildBackup(await readAll(), now), null, 2);
    await writeBackupFile(dir, json, new Date(now));
    await patchAutoBackup({ lastAt: now, status: 'ok', error: undefined, folderName: dir.name });
    return 'ok';
  } catch (error) {
    void logError('auto-backup', error);
    await patchAutoBackup({ status: 'error', error: error instanceof Error ? error.message.slice(0, 200) : 'unknown' }).catch(() => {});
    return 'error';
  }
}

// ---- actions that need a user gesture (call them from a click) ---------------------------------------------

/** The folder picker exists (Chromium); Firefox has none, so the automatic backup cannot be set up there. */
export const canPickBackupFolder = (): boolean =>
  typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

/** Ask for a folder, remember it, turn the backup on and make the first file. False if the user cancelled. */
export async function chooseBackupFolder(): Promise<boolean> {
  const picker = (window as unknown as { showDirectoryPicker(options: object): Promise<FolderHandle> }).showDirectoryPicker;
  let handle: FolderHandle;
  try {
    handle = await picker.call(window, { id: 'tabivore-backup', mode: 'readwrite' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return false;
    throw error;
  }
  await saveFolder(handle);
  await patchAutoBackup({ enabled: true, folderName: handle.name, status: 'ok', error: undefined });
  await runAutoBackup({ force: true });
  return true;
}

/** The browser asked again: renew the permission for the picked folder, then write what is due. */
export async function restoreBackupAccess(): Promise<AutoBackupResult> {
  const dir = await loadFolder();
  if (!dir) {
    await patchAutoBackup({ status: 'needs-access' });
    return 'needs-access';
  }
  if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') return 'needs-access';
  return runAutoBackup({ force: true });
}

export async function disableAutoBackup(): Promise<void> {
  await patchAutoBackup({ enabled: false, status: 'ok', error: undefined });
  await forgetFolder().catch(() => {});
}

/** The hourly check exists while the backup is on; called when the setting or the browser state changes. */
export async function syncAutoBackupAlarm(): Promise<void> {
  const { enabled } = await autoBackupItem.getValue();
  const alarm = await chrome.alarms.get(AUTO_BACKUP_ALARM);
  if (enabled && !alarm) await chrome.alarms.create(AUTO_BACKUP_ALARM, { delayInMinutes: 1, periodInMinutes: AUTO_BACKUP_CHECK_MINUTES });
  if (!enabled && alarm) await chrome.alarms.clear(AUTO_BACKUP_ALARM);
}
