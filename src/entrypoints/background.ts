import { GROUP_MENU, isUiMessage, type BackgroundMessage, type CommandResult, type ContentMessage, type QueryClosableResponse, type SwipeCloseResponse, type UiMessage } from '@/lib/messages';
import { createMenus, applyPrefs, watchMenus } from '@/lib/menus';
import { isOwnPage } from '@/lib/sender';
import { colorSchemeFor } from '@/lib/color-scheme';
import { installErrorLogging, logError } from '@/lib/error-log';
import { traceGesture } from '@/lib/gesture-log';
import { cleanDetail, isGestureEvent } from '@/lib/gesture-trace';
import { syncActionTitle } from '@/lib/action';
import { syncCopyLinkKey } from '@/lib/copy-link-key';
import { ensureLocale } from '@/lib/locale-prefs';
import { isFirstInstall, openOwnPage } from '@/lib/own-page';
import { noteTexts } from '@/lib/note-texts';
import { describeSaveError } from '@/lib/shelf';
import { AUTO_BACKUP_ALARM, autoBackupItem, runAutoBackup, syncAutoBackupAlarm } from '@/lib/auto-backup';
import * as stash from '@/lib/stash';
import { loadSettings, watchSettings } from '@/lib/storage';
import { t } from '@/lib/t';
import * as tabs from '@/lib/tabs';

const MAX_DELAY_MS = 500;

/** The text of the link that was right-clicked, from the page's content script. */
async function linkTextFrom(tabId: number | undefined, url: string): Promise<string | undefined> {
  if (tabId === undefined) return undefined;
  const message: BackgroundMessage = { type: 'link-text', url };
  try {
    return (await chrome.tabs.sendMessage<BackgroundMessage, string>(tabId, message, { frameId: 0 })) || undefined;
  } catch {
    return undefined; // page we cannot script, or a link inside a frame
  }
}

/**
 * Copy the tab's address and say so on its page. Firefox's background may write while its key press is handled;
 * Chromium's worker has no clipboard, so the page copies (`copied`: it already did, on Cmd+Shift+C). Browser
 * pages have no script to copy for us, so nothing happens there.
 */
async function copyLink(tabId: number | undefined, url: string, copied?: boolean) {
  try {
    if (import.meta.env.FIREFOX) {
      copied ??= await navigator.clipboard?.writeText(url).then(
        () => true,
        () => undefined,
      );
    }
    if (tabId === undefined) return;
    const here: BackgroundMessage = { type: 'copy-link-here' };
    copied ??= await chrome.tabs.sendMessage<BackgroundMessage, boolean>(tabId, here, { frameId: 0 }).then(
      (done) => done === true,
      () => undefined,
    );
    if (copied === undefined) return;
    await ensureLocale();
    const message: BackgroundMessage = { type: 'link-copied', text: copied ? t('note.linkCopied') : t('note.linkNotCopied') };
    await chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => {});
  } catch (error) {
    void logError('background', error);
  }
}

/** Reply as soon as the close is certain so the page can animate, then close after `delayMs`. */
async function swipeClose(tabId: number, delayMs: number, reply: (r: SwipeCloseResponse) => void) {
  let replied = false;
  const respond = (closed: boolean) => {
    if (!replied) reply({ closed });
    replied = true;
  };
  try {
    const plan = await tabs.planClose(tabId);
    if (!plan) {
      void traceGesture('no-target');
      return respond(false);
    }
    void traceGesture('closed');
    respond(true);
    await new Promise((r) => setTimeout(r, Math.min(Math.max(delayMs, 0), MAX_DELAY_MS)));
    await tabs.finishClose(plan);
  } catch (error) {
    void logError('background', error);
    respond(false);
  }
}

async function runUiCommand(message: UiMessage, incognito = false): Promise<CommandResult> {
  const run = (): Promise<CommandResult> => {
    switch (message.type) {
      case 'stash-tab':
        return stash.stashTab(message.tabId, {}, message.closeTab);
      case 'stash-group':
        return stash.stashGroup(message.groupId, message.closeTab);
      case 'restore-group':
        return stash.restoreGroup(message.id, message.mode ?? (import.meta.env.FIREFOX ? 'group' : 'ask'));
      case 'stash-link':
        return stash.stashLink(message.url, message.title, incognito);
    }
  };
  return ensureLocale().then(run).catch((error) => {
    void logError('background', error);
    return { ok: false, error: describeSaveError(error) };
  });
}

/** Wait for a burst of tab events (a group opening, a page loading its title) to end before saving the group. */
const GROUP_SYNC_DELAY_MS = 1500;
let groupSyncTimer: ReturnType<typeof setTimeout> | undefined;
let groupSyncStarted: number | undefined;
function scheduleGroupSync() {
  groupSyncStarted ??= Date.now();
  clearTimeout(groupSyncTimer);
  groupSyncTimer = setTimeout(() => {
    groupSyncStarted = undefined;
    void stash.syncLiveGroups().catch((error) => logError('group-sync', error));
  }, Math.min(GROUP_SYNC_DELAY_MS, Math.max(0, groupSyncStarted + 12_000 - Date.now())));
}

export default defineBackground(() => {
  installErrorLogging('background');
  // Listeners must be registered synchronously so a sleeping worker wakes up for them.
  chrome.tabs.onCreated.addListener((tab) => void tabs.onTabCreated(tab));
  chrome.tabs.onActivated.addListener((info) => void tabs.onTabActivated(info));
  chrome.tabs.onRemoved.addListener((tabId) => void tabs.onTabRemoved(tabId));
  chrome.tabs.onReplaced.addListener((added, removed) => void tabs.onTabReplaced(added, removed));
  chrome.tabs.onDetached.addListener((tabId, info) => void tabs.onTabDetached(tabId, info));

  // Saved groups follow their open groups: any change of a grouped tab, or of a group, saves it again.
  const NO_GROUP = -1;
  chrome.tabs.onUpdated.addListener((_tabId, change, tab) => {
    const grouped = (tab.groupId ?? NO_GROUP) !== NO_GROUP || change.groupId !== undefined;
    // A finished load counts too: a group is not saved while one of its tabs loads (stash.syncLiveGroups).
    const changed = change.url !== undefined || change.title !== undefined || change.groupId !== undefined || change.status === 'complete';
    if (grouped && changed) scheduleGroupSync();
  });
  chrome.tabs.onRemoved.addListener(scheduleGroupSync);
  chrome.tabs.onMoved.addListener(scheduleGroupSync);
  chrome.tabs.onAttached.addListener(scheduleGroupSync);
  chrome.tabGroups.onCreated.addListener(scheduleGroupSync);
  chrome.tabGroups.onUpdated.addListener(scheduleGroupSync);
  chrome.tabGroups.onRemoved.addListener(scheduleGroupSync);

  chrome.runtime.onMessage.addListener((message: ContentMessage | UiMessage, sender, sendResponse) => {
    if (isUiMessage(message)) {
      // Only our own pages (popup, new tab) may stash and restore.
      if (!isOwnPage(sender, chrome.runtime.id, chrome.runtime.getURL(''))) return false;
      void runUiCommand(message, sender.tab?.incognito).then(sendResponse);
      return true;
    }

    const tabId = sender.tab?.id;
    if (tabId === undefined || sender.frameId !== 0) return false;

    if (message.type === 'query-closable') {
      tabs
        .isClosable(tabId)
        .then(async (closable) => {
          // Not traced: the page asks on every load. The swipe itself reports what it decided.
          if (!closable) await ensureLocale();
          sendResponse({ closable, ...(closable ? {} : { hint: t('swipe.notClosable') }) } satisfies QueryClosableResponse);
        })
        .catch((error) => {
          void logError('background', error);
          // No verdict: the page keeps the answer unknown and asks again, instead of remembering "no".
          sendResponse({});
        });
      return true;
    }
    if (message.type === 'swipe-close') {
      void swipeClose(tabId, message.delayMs, sendResponse);
      return true;
    }
    if (message.type === 'gesture-trace') {
      if (isGestureEvent(message.event)) void traceGesture(message.event, cleanDetail(message.detail));
      return false;
    }
    if (message.type === 'copy-link') {
      if (sender.tab?.url) void copyLink(tabId, sender.tab.url, message.copied);
      void syncCopyLinkKey().catch((error) => logError('background', error)); // the key may have been reassigned since
      return false;
    }
    if (message.type === 'stash-with-note') {
      void stash.stashTab(tabId, { quote: message.quote, note: message.note }).then(sendResponse, (error) => sendResponse({ ok: false, error: describeSaveError(error) }));
      return true;
    }
    return false;
  });

  // The browser says which tab the key was pressed in; the "active tab of the last focused window" may differ.
  chrome.commands.onCommand.addListener((command, tab) => {
    const tabId = tab?.id;
    if (command === 'stash-tab') void stash.stashTab(tabId);
    if (command === 'stash-group') void stash.stashGroup(tab?.groupId);
    // One-off versions that ignore "close after stashing"; no default keys (assign at chrome://extensions/shortcuts).
    if (command === 'stash-tab-keep') void stash.stashTab(tabId, {}, false);
    if (command === 'stash-tab-close') void stash.stashTab(tabId, {}, true);
    if (command === 'copy-link' && tab?.url) void copyLink(tab.id, tab.url);
  });

  // Menu titles follow the browser's language, so rebuild them on install and on every browser start.
  // The icon's tooltip says what a click does, in the language chosen in the settings.
  chrome.runtime.onInstalled.addListener((details) => {
    void Promise.all([createMenus(), syncActionTitle(), stash.syncArchiveAlarm(), syncAutoBackupAlarm()]).catch((error) => logError('background', error));
    // A short welcome, only for a fresh install: never after an update or a reload.
    if (isFirstInstall(details)) void openOwnPage('welcome').catch((error) => logError('background', error));
  });
  chrome.runtime.onStartup.addListener(
    () =>
      void Promise.all([stash.markBrowserStart(), createMenus(), syncActionTitle(), stash.syncArchiveAlarm(), syncAutoBackupAlarm()])
        .then(() => runAutoBackup())
        .catch((error) => logError('background', error)),
  );
  void chrome.alarms.get(stash.BADGE_ALARM).then((alarm) => {
    if (!alarm) return syncActionTitle();
  }).catch((error) => logError('background', error));

  // No popup: a click on the icon stashes the tab, or opens the settings when the user turned that off.
  chrome.action.onClicked.addListener(async (tab) => {
    if ((await loadSettings()).stashOnIconClick) void stash.stashTab(tab.id);
    else void chrome.runtime.openOptionsPage();
  });

  // A language chosen in the settings: speak it here too, and relabel the menus and the icon. What was applied
  // last is kept in storage.session (menus.ts), so a change that woke the worker is not mistaken for no change.
  // The auto-archive alarm follows its setting.
  watchSettings((settings) => {
    void applyPrefs(settings).catch((error) => logError('background', error));
    if (settings.syncGroups) scheduleGroupSync();
    void stash.syncArchiveAlarm().catch((error) => logError('background', error));
  });
  void loadSettings().then(applyPrefs).catch((error) => logError('background', error));
  watchMenus();
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (typeof info.menuItemId === 'string' && info.menuItemId.startsWith(GROUP_MENU) && tab?.id !== undefined) {
      await stash.addToGroup(tab.id, info.menuItemId.slice(GROUP_MENU.length));
      return;
    }
    if (info.menuItemId === 'stash-tab' && tab?.id !== undefined) void stash.stashTab(tab.id);
    if (info.menuItemId === 'open-shelf') void openOwnPage('newtab', tab?.incognito).catch((error) => logError('background', error));
    if (info.menuItemId === 'stash-tab-keep' && tab?.id !== undefined) void stash.stashTab(tab.id, {}, false);
    if (info.menuItemId === 'stash-tab-close' && tab?.id !== undefined) void stash.stashTab(tab.id, {}, true);
    if (info.menuItemId === 'stash-quote' && tab?.id !== undefined) {
      if (tab.incognito) {
        await stash.stashTab(tab.id).catch((error) => logError('background', error));
        return;
      }
      const quote = info.selectionText ?? '';
      await ensureLocale().catch((error) => logError('background', error));
      const message: BackgroundMessage = { type: 'compose-note', quote, texts: noteTexts(), colorScheme: colorSchemeFor((await loadSettings()).theme) };
      const opened = await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 }).then(
        (shown) => shown === true,
        () => false,
      );
      // A page we cannot script gets no dialog: keep the quote, skip the note, and say so on the icon.
      if (!opened) await stash.stashTab(tab.id, { quote, noteUnavailable: true });
    }
    if (info.menuItemId === 'stash-link' && info.linkUrl) {
      const text = (await linkTextFrom(tab?.id, info.linkUrl)) ?? info.selectionText;
      await stash.stashLink(info.linkUrl, text, tab?.incognito);
    }
  });

  // Auto-archive checks every few minutes while it is turned on (the alarm is created and removed with the setting).
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === stash.ARCHIVE_ALARM) void stash.archiveIdleTabs().catch((error) => logError('auto-archive', error));
    if (alarm.name === stash.BADGE_ALARM) stash.clearBadge(); // the timer died with the sleeping worker
    if (alarm.name === AUTO_BACKUP_ALARM) void runAutoBackup().catch((error) => logError('auto-backup', error));
  });
  // The daily backup's check lives only while it is on. Only a change of "enabled" matters here: the backup
  // itself writes the state (last time, status) and must not start itself again.
  autoBackupItem.watch((state, previous) => {
    if (state.enabled === previous?.enabled) return;
    void syncAutoBackupAlarm().catch((error) => logError('auto-backup', error));
  });
  void syncAutoBackupAlarm().catch((error) => logError('background', error));
  void stash.syncArchiveAlarm().catch((error) => logError('background', error));

  void tabs.syncFromTabs();
  // Every wake of the worker: the command's key can only be changed by hand, and there is no event for it.
  void syncCopyLinkKey().catch((error) => logError('background', error));
});
