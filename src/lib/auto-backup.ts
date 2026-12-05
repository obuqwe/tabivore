/**
 * Automatic daily backup into a folder the user picked.
 *
 * Why a folder handle and not the downloads API: the folder is the user's choice (a synced one, a disk),
 * old files can be removed, and no permission is added to the manifest. The price is that the browser may
 * ask again before it lets the background write: then the status turns to "needs-access" and one click on a
 * button (a user gesture is required) restores it. Nothing is written while the browser is closed; a missed
 * day is made up on the next hourly check after the start.
 *
 * Why it asked every day: Chrome forgets a permission granted "this time" when the browser restarts (and when
 * no page of the extension has been open for a while). Since Chrome 122 the prompt for a stored handle has an
 * "allow on every visit" choice that survives restarts, so the prompts say to pick it. When the browser still
 * forgets, the new tab waits a few days (`shouldAskForAccess`) instead of asking every morning.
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
function patchAutoBackup(patch: Partial<AutoBackupState>, expected?: AutoBackupState): Promise<boolean> {
  return withLock(autoBackupItem.key, async () => {
    const current = await autoBackupItem.getValue();
    if (expected && (!current.enabled || current.folderName !== expected.folderName)) return false;
    await autoBackupItem.setValue({ ...current, ...patch });
    return true;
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
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
      tx.oncomplete = () => resolve(request.result);

      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

const saveFolder = (handle: FolderHandle): Promise<unknown> => withStore('readwrite', (s) => s.put(handle, KEY));
const loadFolder = (): Promise<FolderHandle | undefined> => withStore('readonly', (s) => s.get(KEY));
const forgetFolder = (): Promise<unknown> => withStore('readwrite', (s) => s.delete(KEY));

export type AutoBackupResult = 'skipped' | AutoBackupStatus;

/**
 * Make today's backup if it is due (or always with `force`). Never throws: the outcome is in the stored state.
 * "needs-access" means the browser wants a user gesture before the folder may be written again.
 */
const privateContext = () => typeof chrome !== 'undefined' && chrome.extension?.inIncognitoContext === true;
const backupLock = 'auto-backup:run';

export function runAutoBackup(options: { now?: number; force?: boolean } = {}): Promise<AutoBackupResult> {
  return withLock(backupLock, () => privateContext() ? Promise.resolve('skipped' as const) : writeDueBackup(options));
}

async function writeDueBackup(options: { now?: number; force?: boolean } = {}): Promise<AutoBackupResult> {
  const now = options.now ?? Date.now();
  const state = await autoBackupItem.getValue();
  if (!state.enabled) return 'skipped';
  if (!options.force && !isBackupDue(state, now)) return 'skipped';
  try {
    const dir = await loadFolder();
    if (!dir || (await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      return await patchAutoBackup({ status: 'needs-access', error: undefined }, state) ? 'needs-access' : 'skipped';
    }
    const json = JSON.stringify(buildBackup(await readAll(), now), null, 2);
    await writeBackupFile(dir, json, new Date(now));
    return await patchAutoBackup({ lastAt: now, status: 'ok', error: undefined, folderName: dir.name }, state) ? 'ok' : 'skipped';
  } catch (error) {
    void logError('auto-backup', error);
    await patchAutoBackup({ status: 'error', error: error instanceof Error ? error.message.slice(0, 200) : 'unknown' }, state).catch(() => {});
    return 'error';
  }
}

// ---- actions that need a user gesture (call them from a click) ---------------------------------------------

/** The folder picker exists (Chromium); Firefox has none, so the automatic backup cannot be set up there. */
export const canPickBackupFolder = (): boolean =>
  !privateContext() && typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

/** Ask for a folder, remember it, turn the backup on and make the first file. False if the user cancelled. */
export function chooseBackupFolder(): Promise<boolean> {
  return withLock(backupLock, () => privateContext() ? Promise.resolve(false) : chooseFolder());
}

async function chooseFolder(): Promise<boolean> {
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
  await writeDueBackup({ force: true });
  return true;
}

/** The browser asked again: renew the permission for the picked folder, then write what is due. */
export function restoreBackupAccess(): Promise<AutoBackupResult> {
  return withLock(backupLock, restoreAccess);
}

async function restoreAccess(): Promise<AutoBackupResult> {
  if (privateContext() || !(await autoBackupItem.getValue()).enabled) return 'skipped';
  const dir = await loadFolder();
  if (!dir) {
    await patchAutoBackup({ status: 'needs-access' });
    return 'needs-access';
  }
  // No prompt when the access is already back (granted on another page, or kept "on every visit").
  if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') {
    return 'needs-access';
  }
  return writeDueBackup({ force: true });
}

/**
 * Called when a page of the extension opens (no gesture, so it never prompts): if the stored state says the
 * access is lost but the browser has it again, write what is due now instead of showing a stale request.
 */
export function resumeAutoBackupIfAllowed(): Promise<void> {
  return withLock(backupLock, resumeIfAllowed);
}

async function resumeIfAllowed(): Promise<void> {
  if (privateContext()) return;
  const state = await autoBackupItem.getValue();
  if (!state.enabled || state.status !== 'needs-access') return;
  const dir = await loadFolder();
  if (dir && (await dir.queryPermission({ mode: 'readwrite' })) === 'granted') await writeDueBackup({ force: true });
}

export function disableAutoBackup(): Promise<void> {
  return withLock(backupLock, async () => {
    if (privateContext()) return;
    await patchAutoBackup({ enabled: false, status: 'ok', error: undefined });
    await forgetFolder().catch(() => {});
  });
}

/** The hourly check exists while the backup is on; called when the setting or the browser state changes. */
export function syncAutoBackupAlarm(): Promise<void> {
  return withLock('alarm:auto-backup', async () => {
    const { enabled } = await autoBackupItem.getValue();
    const alarm = await chrome.alarms.get(AUTO_BACKUP_ALARM);
    if (enabled && !alarm) await chrome.alarms.create(AUTO_BACKUP_ALARM, { delayInMinutes: 1, periodInMinutes: AUTO_BACKUP_CHECK_MINUTES });
    if (!enabled && alarm) await chrome.alarms.clear(AUTO_BACKUP_ALARM);
  });
}
