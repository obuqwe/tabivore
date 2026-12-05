import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import Options from '../src/entrypoints/options/App.svelte';
import Welcome from '../src/entrypoints/welcome/App.svelte';
import { DEFAULT_SETTINGS } from '../src/lib/storage';
import { t } from '../src/lib/t';
import { describeSaveError } from '../src/lib/shelf';

const db = vi.hoisted(() => ({
  watchers: new Map<string, (value: unknown) => void>(), initial: { enabled: true }, autoNow: vi.fn(),
  feedback: vi.fn(async () => 'report'), download: vi.fn(), backup: vi.fn(), settingsWrites: vi.fn(),
}));
vi.mock('@wxt-dev/storage', () => ({ storage: { defineItem: (key: string, opts: { fallback: unknown }) => ({
  key, getValue: async () => key === 'local:settings' ? db.initial : opts.fallback,
  setValue: key === 'local:settings' ? db.settingsWrites : vi.fn(), watch(cb: (value: unknown) => void) { db.watchers.set(key, cb); return () => db.watchers.delete(key); },
}) } }));
vi.mock('../src/lib/feedback', () => ({ collectReport: db.feedback, downloadReport: db.download, FEEDBACK_URL: 'https://feedback.test/' }));
vi.mock('../src/lib/backup-io', () => ({ downloadBackup: db.backup }));
vi.mock('../src/lib/auto-backup', () => ({
  DEFAULT_AUTO_BACKUP: {}, autoBackupItem: { getValue: async () => ({ enabled: true, status: 'ok' }), watch: () => () => {} },
  runAutoBackup: db.autoNow, canPickBackupFolder: () => true, resumeAutoBackupIfAllowed: async () => {},
}));

let component: ReturnType<typeof mount>;
const createTab = vi.fn(async () => ({}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('chrome', { commands: { getAll: async () => [] }, storage: { local: { getBytesInUse: async () => 0 } }, tabs: { create: createTab } });
});
afterEach(async () => { if (component) await unmount(component); vi.unstubAllGlobals(); });
const button = (text: string) => [...document.querySelectorAll('button')].find((item) => item.textContent === text)!;
/** LinkeDOM keeps a range value as text only: give it the number a browser reads from it. */
const setSlider = (slider: HTMLInputElement, value: number) => {
  slider.value = String(value);
  Object.defineProperty(slider, 'valueAsNumber', { configurable: true, get: () => Number(slider.value) });
};

async function showOptions() {
  component = mount(Options, { target: document.body });
  await vi.waitFor(() => expect(document.querySelector('textarea')).toBeTruthy());
}

it('keeps unsaved hosts across unrelated settings updates and labels all layout controls', async () => {
  await showOptions();
  const hosts = document.querySelector('textarea')!;
  hosts.value = 'typing.test';
  hosts.dispatchEvent(new Event('input', { bubbles: true }));
  db.watchers.get('local:settings')!({ ...DEFAULT_SETTINGS, enabled: false });
  flushSync();
  expect(hosts.value).toBe('typing.test');
  db.watchers.get('local:settings')!({ excludedHosts: ['remote.test'] });
  flushSync();
  expect(hosts.value).toBe('remote.test');
  const labels = [...document.querySelectorAll('.layout-block input,.layout-block select')].map((node) => node.getAttribute('aria-label'));
  expect(labels).toHaveLength(8);
  expect(new Set(labels).size).toBe(8);
});

it('guards manual backup and reports failed downloads and feedback copying', async () => {
  await showOptions();
  db.autoNow.mockReturnValueOnce(new Promise(() => {}));
  button(t('backup.autoNow')).click();
  button(t('backup.autoNow')).click();
  expect(db.autoNow).toHaveBeenCalledOnce();
  db.backup.mockRejectedValueOnce(new Error('disk'));
  button(t('backup.export')).click();
  await vi.waitFor(() => expect(document.querySelector('.report.failed')).toBeTruthy());
  db.download.mockImplementationOnce(() => { throw new Error('disk'); });
  const feedbackStatus = () => button(t('feedback.save')).closest('section')!.querySelector('[role=status]')?.textContent ?? '';
  expect(feedbackStatus()).toBe('');
  button(t('feedback.save')).click();
  await vi.waitFor(() => expect(db.download).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(feedbackStatus()).toBe(describeSaveError(new Error('disk'))));
  // Sending says its own hint once the report is copied, replacing the failure above.
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  button(t('feedback.send')).click();
  await vi.waitFor(() => expect(createTab).toHaveBeenCalledWith({ url: 'https://feedback.test/' }));
  await vi.waitFor(() => expect(feedbackStatus()).toBe(t('feedback.sendHint')));
  // A refused clipboard is reported in place of that hint, and the form still opens.
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
  button(t('feedback.send')).click();
  await vi.waitFor(() => expect(createTab).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(feedbackStatus()).toBe(describeSaveError(new Error('denied'))));
  // A successful save clears the earlier message.
  button(t('feedback.save')).click();
  await vi.waitFor(() => expect(db.download).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(feedbackStatus()).toBe(''));
});

it('updates the threshold label while dragging and saves it on release', async () => {
  await showOptions();
  const slider = document.querySelector<HTMLInputElement>('input[type=range]')!;
  const label = () => slider.previousElementSibling?.textContent;
  setSlider(slider, 300);
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  expect(label()).toBe(t('options.threshold', 300));
  expect(db.settingsWrites).not.toHaveBeenCalled();
  slider.dispatchEvent(new Event('change', { bubbles: true }));
  await vi.waitFor(() => expect(db.settingsWrites).toHaveBeenCalledWith(expect.objectContaining({ threshold: 300 })));
});

it('shows the same pasted URL again after the field was edited', async () => {
  component = mount(Welcome, { target: document.body });
  await tick();
  const field = document.querySelector<HTMLInputElement>('.paste')!;
  const paste = () => field.dispatchEvent(Object.assign(new Event('paste', { bubbles: true }), { clipboardData: { getData: () => 'https://a.test/' } }));
  paste();
  flushSync();
  field.value = '';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  paste();
  flushSync();
  expect(field.value).toBe('https://a.test/');
});
