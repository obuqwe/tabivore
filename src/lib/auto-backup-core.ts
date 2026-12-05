/**
 * The parts of the automatic backup that need nothing from the browser: file names, retention, the "is it due"
 * rule and writing into a folder handle. Kept apart so that they are tested without the extension's storage.
 */
import { backupFileName as manualFileName } from './backup';

/** How many daily files stay in the folder; the oldest of ours are removed after a write. */
export const AUTO_BACKUP_KEEP = 14;

export type AutoBackupStatus = 'ok' | 'needs-access' | 'error';

export interface AutoBackupState {
  enabled: boolean;
  /** The name of the picked folder, for display only. */
  folderName: string;
  lastAt?: number;
  status: AutoBackupStatus;
  error?: string;
}

// ---- file names -------------------------------------------------------------------------------------------

const AUTO_PREFIX = 'tabivore-auto-';
const AUTO_NAME = /^tabivore-auto-\d{4}-\d{2}-\d{2}\.json$/;

export const autoBackupFileName = (now: Date = new Date()): string =>
  manualFileName(now).replace(/^tabivore-/, AUTO_PREFIX);

export const isAutoBackupName = (name: string): boolean => AUTO_NAME.test(name);

/** The oldest of our own files beyond `keep`. Files the user put there are never touched. */
export function staleBackupNames(names: string[], keep: number = AUTO_BACKUP_KEEP): string[] {
  const ours = names.filter(isAutoBackupName).sort();
  return ours.slice(0, Math.max(0, ours.length - keep));
}

const sameDay = (a: number, b: number): boolean => {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
};

/** Whether a file is due: one successful backup per calendar day. */
export const isBackupDue = (state: AutoBackupState, now: number): boolean =>
  state.enabled && (state.status !== 'ok' || state.lastAt === undefined || !sameDay(state.lastAt, now));

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long the new tab stays quiet about a lost folder permission. A permission granted "this time" is gone
 * after every restart of the browser, and asking about it every morning is worse than missing a day or two:
 * the hourly check keeps trying, and the settings page shows the state at once.
 */
export const AUTO_BACKUP_ASK_AFTER_DAYS = 3;

/** Whether the new tab should ask to allow the folder again: only after days without a successful backup. */
export const shouldAskForAccess = (state: AutoBackupState, now: number): boolean =>
  state.enabled &&
  state.status === 'needs-access' &&
  (state.lastAt === undefined || now - state.lastAt >= AUTO_BACKUP_ASK_AFTER_DAYS * DAY_MS);

/** What is used of a directory handle (the permission methods are not in the DOM typings yet). */
export interface FolderHandle {
  readonly name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>;
  }>;
  removeEntry(name: string): Promise<void>;
  values(): AsyncIterable<{ kind: string; name: string }>;
  queryPermission(descriptor: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(descriptor: { mode: 'readwrite' }): Promise<PermissionState>;
}

// ---- writing ----------------------------------------------------------------------------------------------

/** Write today's file (replacing the one of the same day), then drop the oldest beyond `keep`. Returns its name. */
export async function writeBackupFile(dir: FolderHandle, json: string, now: Date, keep: number = AUTO_BACKUP_KEEP): Promise<string> {
  const name = autoBackupFileName(now);
  const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await writable.write(json);
  } catch (error) {
    await writable.abort?.().catch(() => {});
    throw error;
  }
  await writable.close(); // the browser swaps the file in only here: a failed write leaves the old one
  try {
    const names: string[] = [];
    for await (const entry of dir.values()) if (entry.kind === 'file') names.push(entry.name);
    for (const old of staleBackupNames(names, keep)) await dir.removeEntry(old).catch(() => {});
  } catch {
    // the file is written; failing to tidy up is not worth reporting as a failed backup
  }
  return name;
}

