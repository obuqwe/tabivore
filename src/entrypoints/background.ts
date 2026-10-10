import { isUiMessage, type BackgroundMessage, type CommandResult, type ContentMessage, type QueryClosableResponse, type SwipeCloseResponse, type UiMessage } from '@/lib/messages';
import { colorSchemeFor } from '@/lib/color-scheme';
import { installErrorLogging, logError } from '@/lib/error-log';
import { traceGesture } from '@/lib/gesture-log';
import { cleanDetail, isGestureEvent } from '@/lib/gesture-trace';
import { syncActionTitle } from '@/lib/action';
import { ensureLocale } from '@/lib/locale-prefs';
import { isFirstInstall, openOwnPage } from '@/lib/own-page';
import { noteTexts } from '@/lib/note-texts';
import { describeSaveError } from '@/lib/shelf';
import * as stash from '@/lib/stash';
import { loadSettings, watchSettings } from '@/lib/storage';
import { setLanguage, t } from '@/lib/t';
import * as tabs from '@/lib/tabs';

const MAX_DELAY_MS = 500;
const ARCHIVE_ALARM = 'auto-archive';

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
  await ensureLocale(); // error texts come back in the user's language
  const run = (): Promise<CommandResult> => {
    switch (message.type) {
      case 'stash-tab':
        return stash.stashTab(message.tabId, {}, message.closeTab);
      case 'stash-group':
        return stash.stashGroup(message.groupId, message.closeTab);
      case 'restore-group':
        return stash.restoreGroup(message.id);
      case 'stash-link':
        return stash.stashLink(message.url, message.title, incognito);
    }
  };
  return run().catch((error) => {
    void logError('background', error);
    return { ok: false, error: describeSaveError(error) };
  });
}

export default defineBackground(() => {
  installErrorLogging('background');
  // Listeners must be registered synchronously so a sleeping worker wakes up for them.
  chrome.tabs.onCreated.addListener((tab) => void tabs.onTabCreated(tab));
  chrome.tabs.onActivated.addListener((info) => void tabs.onTabActivated(info));
  chrome.tabs.onRemoved.addListener((tabId) => void tabs.onTabRemoved(tabId));
  chrome.tabs.onReplaced.addListener((added, removed) => void tabs.onTabReplaced(added, removed));
  chrome.tabs.onDetached.addListener((tabId, info) => void tabs.onTabDetached(tabId, info));

  chrome.runtime.onMessage.addListener((message: ContentMessage | UiMessage, sender, sendResponse) => {
    if (isUiMessage(message)) {
      // Only our own pages (popup, new tab) may stash and restore.
      if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return false;
      void runUiCommand(message, sender.tab?.incognito).then(sendResponse);
      return true;
    }

    const tabId = sender.tab?.id;
    if (tabId === undefined || sender.frameId !== 0) return false;

    if (message.type === 'query-closable') {
      tabs
        .isClosable(tabId)
        .then(async (closable) => {
          void traceGesture('opened-by-link', closable ? 'yes' : 'no');
          if (!closable) await ensureLocale();
          sendResponse({ closable, ...(closable ? {} : { hint: t('swipe.notClosable') }) } satisfies QueryClosableResponse);
        })
        .catch((error) => {
          void logError('background', error);
          sendResponse({ closable: false } satisfies QueryClosableResponse);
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
    if (message.type === 'stash-with-note') {
      void stash.stashTab(tabId, { quote: message.quote, note: message.note }).then(sendResponse);
      return true;
    }
    return false;
  });

  chrome.commands.onCommand.addListener((command) => {
    if (command === 'stash-tab') void stash.stashTab();
    if (command === 'stash-group') void stash.stashGroup();
    // One-off versions that ignore "close after stashing"; no default keys (assign at chrome://extensions/shortcuts).
    if (command === 'stash-tab-keep') void stash.stashTab(undefined, {}, false);
    if (command === 'stash-tab-close') void stash.stashTab(undefined, {}, true);
  });

  // Menu titles follow the browser's language, so rebuild them on install and on every browser start.
  const createMenus = async () => {
    await ensureLocale();
    chrome.contextMenus.removeAll(() => {
      // "page" alone only matches empty page areas, so list the other places a right-click can land.
      // Not "link": there the menu is about the link, not the tab. The tab strip itself cannot be extended.
      chrome.contextMenus.create({
        id: 'stash-tab',
        title: t('menu.stashTab'),
        contexts: ['page', 'frame', 'editable', 'image', 'video', 'audio', 'action'],
      });
      // Right-click on the toolbar icon: a one-off stash that ignores "close after stashing".
      chrome.contextMenus.create({ id: 'stash-tab-keep', title: t('menu.stashTabKeep'), contexts: ['action'] });
      chrome.contextMenus.create({ id: 'stash-tab-close', title: t('menu.stashTabClose'), contexts: ['action'] });
      // The shelf lives on our new tab page; this reaches it even when the browser's standard new tab is back.
      chrome.contextMenus.create({ id: 'open-shelf', title: t('menu.openShelf'), contexts: ['action'] });
      // With text selected the menu offers to keep it as a quote instead.
      chrome.contextMenus.create({ id: 'stash-quote', title: t('menu.stashQuote'), contexts: ['selection'] });
      chrome.contextMenus.create({ id: 'stash-link', title: t('menu.stashLink'), contexts: ['link'] });
    });
  };
  // The icon's tooltip says what a click does, in the language chosen in the settings.
  chrome.runtime.onInstalled.addListener((details) => {
    void Promise.all([createMenus(), syncActionTitle()]);
    // A short welcome, only for a fresh install: never after an update or a reload.
    if (isFirstInstall(details)) void openOwnPage('welcome').catch((error) => logError('background', error));
  });
  chrome.runtime.onStartup.addListener(() => void Promise.all([createMenus(), syncActionTitle()]));
  void syncActionTitle();

  // No popup: a click on the icon stashes the tab, or opens the settings when the user turned that off.
  chrome.action.onClicked.addListener(async (tab) => {
    if ((await loadSettings()).stashOnIconClick) void stash.stashTab(tab.id);
    else void chrome.runtime.openOptionsPage();
  });

  // A language chosen in the settings: speak it here too, and relabel the menus and the icon.
  let shown: { language: string; icon: boolean } | undefined;
  watchSettings((settings) => {
    if (shown && settings.language !== shown.language) {
      setLanguage(settings.language);
      void createMenus();
    }
    if (shown && (settings.language !== shown.language || settings.stashOnIconClick !== shown.icon)) void syncActionTitle();
    shown = { language: settings.language, icon: settings.stashOnIconClick };
  });
  void loadSettings().then((settings) => (shown ??= { language: settings.language, icon: settings.stashOnIconClick }));
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === 'stash-tab' && tab?.id !== undefined) void stash.stashTab(tab.id);
    if (info.menuItemId === 'open-shelf') void openOwnPage('newtab').catch((error) => logError('background', error));
    if (info.menuItemId === 'stash-tab-keep' && tab?.id !== undefined) void stash.stashTab(tab.id, {}, false);
    if (info.menuItemId === 'stash-tab-close' && tab?.id !== undefined) void stash.stashTab(tab.id, {}, true);
    if (info.menuItemId === 'stash-quote' && tab?.id !== undefined) {
      const quote = info.selectionText ?? '';
      await ensureLocale();
      const message: BackgroundMessage = { type: 'compose-note', quote, texts: noteTexts(), colorScheme: colorSchemeFor((await loadSettings()).theme) };
      const opened = await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 }).then(
        () => true,
        () => false,
      );
      // A page we cannot script gets no dialog: keep the quote and skip the note.
      if (!opened) await stash.stashTab(tab.id, { quote });
    }
    if (info.menuItemId === 'stash-link' && info.linkUrl) {
      const text = (await linkTextFrom(tab?.id, info.linkUrl)) ?? info.selectionText;
      await stash.stashLink(info.linkUrl, text, tab?.incognito);
    }
  });

  // Auto-archive checks every few minutes; it is a no-op until turned on in the settings.
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ARCHIVE_ALARM) void stash.archiveIdleTabs();
  });
  void chrome.alarms.get(ARCHIVE_ALARM).then((alarm) => {
    if (!alarm) void chrome.alarms.create(ARCHIVE_ALARM, { periodInMinutes: 5 });
  });

  void tabs.syncFromTabs();
});
