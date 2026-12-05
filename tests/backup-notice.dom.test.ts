import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import BackupNotice from '../src/entrypoints/newtab/components/BackupNotice.svelte';

const backup = vi.hoisted(() => ({
  enabled: true, status: 'needs-access', folderName: 'Daily', error: 'disk full',
  watch: new Set<(value: unknown) => void>(),
}));
const allow = vi.hoisted(() => vi.fn());
const available = vi.hoisted(() => vi.fn(() => true));
vi.mock('../src/lib/auto-backup', () => ({
  autoBackupItem: {
    getValue: async () => backup,
    watch: (cb: (value: unknown) => void) => {
      backup.watch.add(cb);
      return () => backup.watch.delete(cb);
    },
  },
  DEFAULT_AUTO_BACKUP: backup,
  canPickBackupFolder: available, restoreBackupAccess: allow, resumeAutoBackupIfAllowed: async () => {},
}));
vi.mock('../src/lib/error-log', () => ({ logError: vi.fn() }));

afterEach(() => { available.mockReturnValue(true); });

it('ignores a second allow click and announces a failed backup', async () => {
  let finish!: (value: string) => void;
  allow.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const component = mount(BackupNotice, { target: document.body });
  flushSync();
  const button = document.querySelector('button')!;
  button.click();
  button.click();
  expect(allow).toHaveBeenCalledOnce();
  finish('error');
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')?.textContent).toContain('disk full'));
  await unmount(component);
});

it('hides the request in private windows', async () => {
  available.mockReturnValue(false);
  const component = mount(BackupNotice, { target: document.body });
  flushSync();
  expect(document.querySelector('button')).toBeNull();
  await unmount(component);
});

it('uses friendly error text on thrown failure and clears alert when status becomes ok', async () => {
  allow.mockRejectedValueOnce(new Error('raw internal error'));
  const component = mount(BackupNotice, { target: document.body });
  flushSync();
  document.querySelector('button')!.click();
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')?.textContent).toBeTruthy());
  expect(document.querySelector('[role=alert]')?.textContent).not.toContain('raw internal error');
  for (const cb of backup.watch) cb({ ...backup, status: 'ok' });
  flushSync();
  expect(document.querySelector('[role=alert]')).toBeNull();
  await unmount(component);
});
