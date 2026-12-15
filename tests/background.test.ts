import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ContentMessage, UiMessage } from '../src/lib/messages';

const mocks = vi.hoisted(() => ({
  sync: vi.fn(async () => {}), title: vi.fn(async () => {}), locale: vi.fn(async () => {}),
  addToGroup: vi.fn(), stashTab: vi.fn(async () => ({ ok: true })), badge: false,
}));
vi.mock('../src/lib/stash', () => ({
  addToGroup: mocks.addToGroup, syncArchiveAlarm: async () => {}, BADGE_ALARM: 'badge', syncLiveGroups: mocks.sync, stashTab: mocks.stashTab,
}));
vi.mock('../src/lib/tabs', () => ({ syncFromTabs: async () => {} }));
vi.mock('../src/lib/locale-prefs', () => ({ ensureLocale: mocks.locale }));
vi.mock('../src/lib/action', () => ({ syncActionTitle: mocks.title }));
vi.mock('../src/lib/menus', () => ({ watchMenus: vi.fn(), applyPrefs: async () => {} }));
vi.mock('../src/lib/storage', () => ({ loadSettings: async () => ({}), watchSettings: vi.fn() }));
vi.mock('../src/lib/gesture-log', () => ({ traceGesture: vi.fn() }));
vi.mock('../src/lib/error-log', () => ({ logError: vi.fn(), installErrorLogging: vi.fn() }));
vi.mock('../src/lib/copy-link-key', () => ({ syncCopyLinkKey: async () => {} }));
vi.mock('../src/lib/auto-backup', () => ({ autoBackupItem: { watch: vi.fn() }, syncAutoBackupAlarm: async () => {} }));

function event<Args extends unknown[]>() {
  const handlers: Array<(...args: Args) => unknown> = [];
  return {
    addListener(fn: (...args: Args) => unknown) { handlers.push(fn); },
    emit(...args: Args) { return handlers.map((fn) => fn(...args)); },
  };
}
const makeEvents = () => ({
  command: event<[string, { id: number; url: string }]>(),
  message: event<[ContentMessage | UiMessage, Partial<chrome.runtime.MessageSender>, (r: unknown) => void]>(),
  menu: event<[{ menuItemId: string }, { id: number; incognito: boolean }]>(),
  updated: event<[number, { title: string }, { groupId: number }]>(),
});
let events: ReturnType<typeof makeEvents>;
const sendMessage = vi.fn();

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers();
  events = makeEvents();
  const silent = { addListener: vi.fn() };
  const shared = { onCreated: silent, onRemoved: silent, onUpdated: silent };
  vi.stubGlobal('defineBackground', (initialize: () => void) => initialize());
  vi.stubGlobal('chrome', {
    runtime: { id: 'test', getURL: () => 'chrome-extension://test/', onMessage: events.message, onStartup: silent, onInstalled: silent },
    action: { onClicked: silent }, commands: { onCommand: events.command }, contextMenus: { onClicked: events.menu },
    tabGroups: shared, tabs: { ...shared, onUpdated: events.updated, onMoved: silent, onActivated: silent, onAttached: silent, onDetached: silent, onReplaced: silent, sendMessage },
    alarms: { onAlarm: silent, get: async () => mocks.badge ? { name: 'badge' } : undefined },
  });
  await import('../src/entrypoints/background');
});

afterEach(() => {
  mocks.badge = false;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('falls back to the page clipboard on Firefox and reports its result', async () => {
  vi.stubEnv('FIREFOX', 'true');
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
  sendMessage.mockResolvedValueOnce(true).mockResolvedValue(undefined);
  events.command.emit('copy-link', { id: 8, url: 'https://a.test/' });
  await vi.advanceTimersByTimeAsync(0);
  expect(sendMessage.mock.calls.map((call) => call[1].type)).toEqual(['copy-link-here', 'link-copied']);
  expect(sendMessage.mock.calls[1]![1].text).toBe('Link copied');
});

it('replies to UI and note requests even when locale or stash initialization fails', async () => {
  const reply = vi.fn();
  const sender = { id: 'test', url: 'chrome-extension://test/newtab.html', frameId: 0, tab: { id: 4 } } as chrome.runtime.MessageSender;
  mocks.locale.mockRejectedValueOnce(new Error('locale'));
  events.message.emit({ type: 'stash-tab' }, sender, reply);
  mocks.stashTab.mockRejectedValueOnce(new Error('locale'));
  events.message.emit({ type: 'stash-with-note', quote: 'q', note: 'n' }, sender, reply);
  await vi.advanceTimersByTimeAsync(0);
  expect(reply.mock.calls).toEqual([[expect.objectContaining({ ok: false })], [expect.objectContaining({ ok: false })]]);
});

it('refuses private quotes before opening the dialog', async () => {
  await Promise.all(events.menu.emit({ menuItemId: 'stash-quote' }, { id: 4, incognito: true }));
  expect(sendMessage).not.toHaveBeenCalled();
  expect(mocks.stashTab).toHaveBeenCalledWith(4);
});

it('syncs within the ceiling during continuous grouped title updates', async () => {
  for (let second = 0; second < 13; second++) {
    events.updated.emit(4, { title: String(second) }, { groupId: 2 });
    await vi.advanceTimersByTimeAsync(1000);
  }
  expect(mocks.sync).toHaveBeenCalledOnce();
});

it('skips resetting the action tooltip on wake while a badge alarm is active, and syncs otherwise', async () => {
  expect(mocks.title).toHaveBeenCalledOnce();
  vi.resetModules();
  mocks.title.mockClear();
  mocks.badge = true;
  await import('../src/entrypoints/background');
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.title).not.toHaveBeenCalled();
});

it('does not send link-copied or load locale when copy-link runs on an unscriptable page', async () => {
  mocks.locale.mockClear();
  sendMessage.mockRejectedValueOnce(new Error('Receiving end does not exist'));
  events.command.emit('copy-link', { id: 8, url: 'chrome://settings' });
  await vi.advanceTimersByTimeAsync(0);
  expect(sendMessage).toHaveBeenCalledTimes(1);
  expect(mocks.locale).not.toHaveBeenCalled();
});

it('passes the right-clicked tab to the group command', async () => {
  events.menu.emit({ menuItemId: 'add-to-group:saved:p' }, { id: 19, incognito: false });
  expect(mocks.addToGroup).toHaveBeenCalledWith(19, 'saved:p');
  expect(mocks.stashTab).not.toHaveBeenCalled();
});
