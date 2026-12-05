import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AutoBackupState } from '../src/lib/auto-backup-core';

const store = vi.hoisted(() => ({ value: {} as AutoBackupState, set: vi.fn() }));
vi.mock('@wxt-dev/storage', () => ({ storage: { defineItem: () => ({
  key: 'local:autoBackup', getValue: async () => store.value, setValue: async (state: AutoBackupState) => { store.set(state); store.value = state; },
}) } }));
vi.mock('../src/lib/backup-io', () => ({ readAll: async () => ({}) }));
vi.mock('../src/lib/error-log', () => ({ logError: vi.fn() }));
import { canPickBackupFolder, chooseBackupFolder, disableAutoBackup, restoreBackupAccess, resumeAutoBackupIfAllowed, runAutoBackup } from '../src/lib/auto-backup';

const write = vi.fn(async () => {});
const dir = {
  name: 'folder', queryPermission: async () => 'granted',
  getFileHandle: async () => ({ createWritable: async () => ({ write, close: async () => {} }) }),
  async *values() {},
};
let abortPut = false;
const open = vi.fn(() => {
  const request = { onsuccess: () => {}, result: {
    close() {},
    transaction() {
      const tx = { oncomplete: () => {}, onabort: () => {}, error: new Error('transaction aborted'),
        objectStore: () => ({
          get: () => ({ result: dir }),
          delete: () => ({}),
          put: () => { if (abortPut) queueMicrotask(() => tx.onabort()); return {}; },
        }),
      };
      setTimeout(() => tx.oncomplete(), 0);
      return tx;
    },
  } };
  queueMicrotask(() => request.onsuccess());
  return request;
});

beforeEach(() => {
  vi.clearAllMocks();
  abortPut = false;
  store.value = { enabled: true, status: 'ok', folderName: 'folder' };
  vi.stubGlobal('indexedDB', { open });
  vi.stubGlobal('window', { showDirectoryPicker: async () => dir });
  vi.stubGlobal('showDirectoryPicker', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

it('serializes competing daily runs with disable', async () => {
  expect(await Promise.all([runAutoBackup(), runAutoBackup(), disableAutoBackup()])).toEqual(['ok', 'skipped', undefined]);
  expect(write).toHaveBeenCalledOnce();
  expect(store.value.enabled).toBe(false);
});

it('does not publish the folder choice until the handle transaction commits', async () => {
  abortPut = true;
  await expect(chooseBackupFolder()).rejects.toThrow('transaction aborted');
  expect(store.set).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it('never accesses partitioned IDB or shared backup state from private pages', async () => {
  vi.stubGlobal('chrome', { extension: { inIncognitoContext: true } });
  expect(canPickBackupFolder()).toBe(false);
  await Promise.all([runAutoBackup(), chooseBackupFolder(), restoreBackupAccess(), resumeAutoBackupIfAllowed(), disableAutoBackup()]);
  expect(open).not.toHaveBeenCalled();
  expect(store.set).not.toHaveBeenCalled();
});
