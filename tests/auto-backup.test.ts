import { describe, expect, it, vi } from 'vitest';
import {
  AUTO_BACKUP_ASK_AFTER_DAYS,
  AUTO_BACKUP_KEEP,
  autoBackupFileName,
  isAutoBackupName,
  isBackupDue,
  shouldAskForAccess,
  staleBackupNames,
  writeBackupFile,
  type AutoBackupState,
  type FolderHandle,
} from '../src/lib/auto-backup-core';

const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
const state = (patch: Partial<AutoBackupState> = {}): AutoBackupState => ({ enabled: true, folderName: 'Backups', status: 'ok', ...patch });

/** A folder in memory: the same calls the browser's handle answers. */
function fakeFolder(initial: string[] = []) {
  const files = new Map<string, string>(initial.map((n) => [n, 'old']));
  const dir = {
    name: 'Backups',
    async getFileHandle(name: string) {
      return {
        async createWritable() {
          let text = '';
          return {
            async write(data: string) {
              text += data;
            },
            async close() {
              files.set(name, text);
            },
          };
        },
      };
    },
    async removeEntry(name: string) {
      files.delete(name);
    },
    async *values() {
      for (const name of files.keys()) yield { kind: 'file', name };
    },
    async queryPermission() {
      return 'granted' as const;
    },
    async requestPermission() {
      return 'granted' as const;
    },
  } satisfies FolderHandle;
  return { dir, files };
}

describe('file names', () => {
  it('make one file a day, sortable by date', () => {
    expect(autoBackupFileName(new Date(2026, 9, 5))).toBe('tabivore-auto-2026-10-05.json');
    expect(isAutoBackupName('tabivore-auto-2026-10-05.json')).toBe(true);
  });

  it('do not take the user\'s own files or the manual exports for ours', () => {
    for (const name of ['tabivore-2026-10-05.json', 'notes.txt', 'tabivore-auto-2026-10-05.json.bak', 'my-tabivore-auto-2026-10-05.json']) {
      expect(isAutoBackupName(name), name).toBe(false);
    }
  });
});

describe('retention', () => {
  const days = (n: number) => Array.from({ length: n }, (_, i) => `tabivore-auto-2026-09-${String(i + 1).padStart(2, '0')}.json`);

  it('keeps the last N and names the oldest to delete', () => {
    expect(staleBackupNames(days(16), 14)).toEqual(days(2));
    expect(staleBackupNames(days(14), 14)).toEqual([]);
  });

  it('never names a file that is not ours', () => {
    expect(staleBackupNames(['readme.txt', 'tabivore-2026-01-01.json', ...days(3)], 1)).toEqual(days(2));
  });
});

describe('when a backup is due', () => {
  it('is not due when off', () => expect(isBackupDue(state({ enabled: false }), noon(2026, 10, 5))).toBe(false));
  it('is due when there is none yet', () => expect(isBackupDue(state(), noon(2026, 10, 5))).toBe(true));
  it('is not due again on the same calendar day', () => {
    expect(isBackupDue(state({ lastAt: noon(2026, 10, 5) }), new Date(2026, 9, 5, 23, 59).getTime())).toBe(false);
  });
  it('is due on the next day', () => {
    expect(isBackupDue(state({ lastAt: new Date(2026, 9, 5, 23, 59).getTime() }), new Date(2026, 9, 6, 0, 1).getTime())).toBe(true);
  });
  it('is due again while the last try did not succeed', () => {
    expect(isBackupDue(state({ lastAt: noon(2026, 10, 5), status: 'needs-access' }), noon(2026, 10, 5))).toBe(true);
  });
});

describe('writing', () => {
  it('writes today\'s file and drops the oldest beyond the limit, leaving other files alone', async () => {
    const old = Array.from({ length: AUTO_BACKUP_KEEP }, (_, i) => `tabivore-auto-2026-09-${String(i + 1).padStart(2, '0')}.json`);
    const { dir, files } = fakeFolder([...old, 'photo.jpg']);
    const name = await writeBackupFile(dir, '{"a":1}', new Date(2026, 9, 5));
    expect(name).toBe('tabivore-auto-2026-10-05.json');
    expect(files.get(name)).toBe('{"a":1}');
    expect(files.has(old[0]!)).toBe(false);
    expect(files.has(old[1]!)).toBe(true);
    expect(files.has('photo.jpg')).toBe(true);
    expect([...files.keys()].filter(isAutoBackupName)).toHaveLength(AUTO_BACKUP_KEEP);
  });

  it('replaces the file of the same day instead of adding another', async () => {
    const { dir, files } = fakeFolder(['tabivore-auto-2026-10-05.json']);
    await writeBackupFile(dir, 'new', new Date(2026, 9, 5, 18));
    expect(files.get('tabivore-auto-2026-10-05.json')).toBe('new');
    expect(files.size).toBe(1);
  });

  it('is still a successful backup when tidying up fails', async () => {
    const { dir, files } = fakeFolder();
    const broken = { ...dir, values: () => { throw new Error('boom'); } } as unknown as FolderHandle;
    await expect(writeBackupFile(broken, 'x', new Date(2026, 9, 5))).resolves.toBe('tabivore-auto-2026-10-05.json');
    expect(files.size).toBe(1);
  });
});

describe('asking to allow the folder again', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = noon(2026, 10, 10);

  it('stays quiet the first days after the browser forgot the permission', () => {
    expect(shouldAskForAccess(state({ status: 'needs-access', lastAt: now - DAY }), now)).toBe(false);
    expect(shouldAskForAccess(state({ status: 'needs-access', lastAt: now - (AUTO_BACKUP_ASK_AFTER_DAYS * DAY - 1) }), now)).toBe(false);
  });

  it('asks once there has been no backup for a few days', () => {
    expect(shouldAskForAccess(state({ status: 'needs-access', lastAt: now - AUTO_BACKUP_ASK_AFTER_DAYS * DAY }), now)).toBe(true);
  });

  it('asks at once when there was never a backup', () => {
    expect(shouldAskForAccess(state({ status: 'needs-access' }), now)).toBe(true);
  });

  it('never asks while the backup works or is off', () => {
    expect(shouldAskForAccess(state({ lastAt: now - 10 * DAY }), now)).toBe(false);
    expect(shouldAskForAccess(state({ enabled: false, status: 'needs-access' }), now)).toBe(false);
  });
});

it('aborts a failed write and preserves its original error', async () => {
  const { dir } = fakeFolder();
  const abort = vi.fn().mockRejectedValue(new Error('already aborted'));
  const close = vi.fn();
  const stream = { write: vi.fn().mockRejectedValue(new Error('disk full')), abort, close };
  const broken = { ...dir, getFileHandle: async () => ({ createWritable: async () => stream }) };
  await expect(writeBackupFile(broken, '{}', new Date())).rejects.toThrow('disk full');
  expect(abort).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
});
