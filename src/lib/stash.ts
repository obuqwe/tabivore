import { syncActionTitle } from './action';
import { logError } from './error-log';
import type { BackgroundMessage, CommandResult } from './messages';
import { closeDelayAfterStash } from './motion';
import {
  addStashedTab,
  cleanAnnotation,
  describeSaveError,
  isGroupColor,
  isStashableUrl,
  linkTitle,
  newId,
  pickIdleTabs,
  saveGroup,
  type StashedGroup,
} from './shelf';
import { ensureLocale } from './locale-prefs';
import { loadSettings } from './storage';
import { t } from './t';
import { liveGroupsItem, stashedGroupsItem, stashedTabsItem, updateItem } from './shelf-storage';

// One operation at a time: they all read-modify-write the same stored lists.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(ensureLocale).then(fn);
  queue = run.catch(() => {});
  return run;
}

const fail = (error: string): CommandResult => ({ ok: false, error });

let badgeTimer: ReturnType<typeof setTimeout> | undefined;

const OK_BADGE_MS = 1500;
/** A failure stays long enough to be noticed and hovered: its reason is the icon's tooltip meanwhile. */
const ERROR_BADGE_MS = 20_000;

/** The worker may sleep before the timer fires, so a long-lived flash also has an alarm that wakes it to clean up. */
export const BADGE_ALARM = 'clear-badge';
export const ARCHIVE_ALARM = 'auto-archive';

/** Take the flash off the icon and restore its normal tooltip. */
export function clearBadge(): void {
  void chrome.action.setBadgeText({ text: '' });
  void syncActionTitle();
}

/**
 * Hotkeys and menus have no window of their own, so confirm on the toolbar icon; a failure says why in the tooltip.
 * `notice` marks a success with a caveat: it is shown like a failure (amber "!") and says the caveat in the tooltip.
 */
function flashBadge(result: CommandResult, notice?: string) {
  const { ok } = result;
  const warn = ok && !!notice;
  void chrome.action.setBadgeBackgroundColor({ color: !ok ? '#d63e34' : warn ? '#f9ab00' : '#34a853' });
  void chrome.action.setBadgeText({ text: ok && !warn ? '✓' : '!' });
  if (warn) void chrome.action.setTitle({ title: `Tabivore: ${notice}` });
  else if (ok) void syncActionTitle();
  else void chrome.action.setTitle({ title: `Tabivore: ${result.error || t('err.generic')}` });
  clearTimeout(badgeTimer); // an earlier flash must not wipe this one
  void chrome.alarms.clear(BADGE_ALARM);
  const long = !ok || warn;
  badgeTimer = setTimeout(clearBadge, long ? ERROR_BADGE_MS : OK_BADGE_MS);
  if (long) void chrome.alarms.create(BADGE_ALARM, { delayInMinutes: 0.5 });
}

/** A stash operation: one at a time, with the outcome shown on the toolbar icon. */
function serialReported(run: () => Promise<CommandResult>, notice?: () => string | undefined): Promise<CommandResult> {
  return serial(async () => {
    // A failed write (storage full) happens before anything is closed, so nothing is lost; say so.
    const result = await run().catch((error): CommandResult => {
      void logError('stash', error);
      return fail(describeSaveError(error));
    });
    flashBadge(result, result.ok ? notice?.() : undefined);
    return result;
  });
}

async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

/** Closing every tab of a window closes the window, so leave a fresh tab behind. */
async function closeTabs(windowId: number, tabIds: number[]): Promise<void> {
  const inWindow = await chrome.tabs.query({ windowId });
  if (inWindow.every((tab) => tab.id !== undefined && tabIds.includes(tab.id))) {
    await chrome.tabs.create({ windowId, active: true });
  }
  await chrome.tabs.remove(tabIds);
}

export interface StashExtras {
  note?: string;
  quote?: string;
  /** The note dialog could not be shown on this page: the quote is kept, and the icon says the note was skipped. */
  noteUnavailable?: boolean;
}

/** Close after stashing: the one-off `closeTab` if given, otherwise the "close after stashing" setting. */
async function shouldClose(closeTab: boolean | undefined): Promise<boolean> {
  return closeTab ?? (await loadSettings()).closeAfterStash;
}

/**
 * Save a tab to the shelf; with "close after stashing" on, close it so it stops using memory.
 * `closeTab` overrides that setting for this one stash (true: close, false: keep open).
 */
export function stashTab(tabId?: number, extras: StashExtras = {}, closeTab?: boolean): Promise<CommandResult> {
  const { noteUnavailable, ...annotationParts } = extras;
  return serialReported(
    async () => {
      const tab = tabId === undefined ? await activeTab() : await chrome.tabs.get(tabId).catch(() => undefined);
      // A tab that is still loading has no `url` yet, only the address it is going to.
      const url = tab?.url || tab?.pendingUrl;
      if (tab?.id === undefined || !isStashableUrl(url)) return fail(t('err.cantStashTab'));
      if (tab.incognito) return fail(t('err.incognito'));

      const annotation = cleanAnnotation(annotationParts);
      await updateItem(stashedTabsItem, (list) =>
        addStashedTab(list, {
          id: newId(),
          url,
          title: tab.title || url,
          savedAt: Date.now(),
          ...(annotation ? { annotations: [annotation] } : {}),
        }),
      );
      const confirmed = await confirmOnPage(tab.id);
      if (await shouldClose(closeTab)) {
        await new Promise((resolve) => setTimeout(resolve, closeDelayAfterStash(confirmed)));
        await closeTabs(tab.windowId, [tab.id]);
      }
      return { ok: true };
    },
    () => (noteUnavailable ? t('err.noteSkipped') : undefined),
  );
}

/** Show on the page that the stash worked; false when it has no script to show it (browser pages, store). */
async function confirmOnPage(tabId: number): Promise<boolean> {
  const message: BackgroundMessage = { type: 'stashed', label: t('note.tabStashed') };
  return chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).then(
    () => true,
    () => false,
  );
}

/** Save a link to the shelf without opening it. */
export function stashLink(url: string, title?: string, fromIncognito = false): Promise<CommandResult> {
  return serialReported(async () => {
    if (fromIncognito) return fail(t('err.incognito'));
    if (!isStashableUrl(url)) return fail(t('err.cantStashLink'));
    await updateItem(stashedTabsItem, (list) =>
      addStashedTab(list, { id: newId(), url, title: linkTitle(title, url), savedAt: Date.now() }),
    );
    return { ok: true };
  });
}

/** Save a tab group (title, color, tabs) to the shelf; optionally close its tabs (`closeTab` overrides the setting once). */
export function stashGroup(groupId?: number, closeTab?: boolean): Promise<CommandResult> {
  return serialReported(async () => {
    const id = groupId ?? (await activeTab())?.groupId;
    if (id === undefined || id === chrome.tabGroups.TAB_GROUP_ID_NONE) return fail(t('err.notInGroup'));

    const group = await chrome.tabGroups.get(id).catch(() => undefined);
    if (!group) return fail(t('err.groupClosed'));
    const inGroup = await chrome.tabs.query({ groupId: id });
    if (inGroup.some((tab) => tab.incognito)) return fail(t('err.incognito'));
    const tabs = inGroup.filter((tab) => isStashableUrl(tab.url));
    if (tabs.length === 0) return fail(t('err.noStashableInGroup'));

    // A group restored from the shelf updates its own card instead of adding a duplicate.
    const live = await liveGroupsItem.getValue();
    const existingId = Object.keys(live).find((savedId) => live[savedId] === id);
    const saved: StashedGroup = {
      id: existingId ?? newId(),
      title: group.title ?? '', // an unnamed group stays unnamed; the shelf words it in the current language
      color: isGroupColor(group.color) ? group.color : 'grey',
      tabs: tabs.map((tab) => ({ url: tab.url!, title: tab.title || tab.url! })),
      savedAt: Date.now(),
    };
    // Stashing a group again keeps what the user did to its card (pinning), so read it under the lock.
    await updateItem(stashedGroupsItem, (list) => {
      const pinned = list.find((g) => g.id === saved.id)?.pinned;
      return saveGroup(list, pinned ? { ...saved, pinned } : saved);
    });

    if (await shouldClose(closeTab)) {
      // Tabs that cannot be stashed (browser pages) stay open and keep the group alive: keep the link to it too.
      const allClosed = tabs.length === inGroup.length;
      if (existingId && allClosed) await updateItem(liveGroupsItem, ({ [existingId]: _gone, ...rest }) => rest);
      else if (existingId) await updateItem(liveGroupsItem, (current) => ({ ...current, [existingId]: id }));
      await closeTabs(group.windowId, tabs.map((tab) => tab.id!));
    } else {
      // Still open: tie the card to this group so stashing again updates it and "Открыть" finds it.
      await updateItem(liveGroupsItem, (current) => ({ ...current, [saved.id]: id }));
    }
    return { ok: true };
  });
}

/** Open a stashed group as a real Chrome tab group with its saved title and color. */
export function restoreGroup(savedId: string): Promise<CommandResult> {
  return serial(async () => {
    const saved = (await stashedGroupsItem.getValue()).find((g) => g.id === savedId);
    if (!saved) return fail(t('err.groupDeleted'));

    // Already open: just bring it forward.
    const liveId = (await liveGroupsItem.getValue())[savedId];
    if (liveId !== undefined) {
      const open = await chrome.tabs.query({ groupId: liveId }).catch(() => []);
      const first = open[0];
      if (first?.id !== undefined) {
        await chrome.tabGroups.update(liveId, { collapsed: false });
        await chrome.windows.update(first.windowId, { focused: true });
        await chrome.tabs.update(first.id, { active: true });
        return { ok: true };
      }
    }

    const urls = saved.tabs.map((tab) => tab.url).filter(isStashableUrl);
    if (urls.length === 0) return fail(t('err.groupEmpty'));

    const created: number[] = [];
    try {
      let windowId = await pickNormalWindow();
      for (const [index, url] of urls.entries()) {
        if (windowId === undefined) {
          // No ordinary window to put them in (only private or app windows): open one.
          const win: chrome.windows.Window | undefined = await chrome.windows.create({ url, focused: true, incognito: false });
          windowId = win?.id;
          const first = win?.tabs?.[0]?.id;
          if (windowId === undefined || first === undefined) throw new Error('window not created');
          created.push(first);
        } else {
          const tab = await chrome.tabs.create({ url, windowId, active: index === 0 });
          if (tab.id === undefined) throw new Error('tab not created');
          created.push(tab.id);
        }
      }
      const [head, ...rest] = created;
      if (head === undefined) throw new Error('nothing was opened');
      const groupId: number = await chrome.tabs.group({ tabIds: [head, ...rest], createProperties: { windowId } });
      await chrome.tabGroups.update(groupId, { title: saved.title, color: saved.color });
      // Only a group that really exists is remembered as live.
      await updateItem(liveGroupsItem, (live) => ({ ...live, [savedId]: groupId }));
    } catch (error) {
      void logError('restore-group', error);
      await Promise.all(created.map((id) => chrome.tabs.remove(id).catch(() => {})));
      return fail(t('err.restoreFailed'));
    }
    return { ok: true };
  });
}

/** An ordinary, non-private window to open a restored group in: the last focused one if it fits, else any. */
async function pickNormalWindow(): Promise<number | undefined> {
  const fits = (w: chrome.windows.Window | undefined): w is chrome.windows.Window =>
    !!w && w.id !== undefined && w.type === 'normal' && !w.incognito;
  const last = await chrome.windows.getLastFocused().catch(() => undefined);
  if (fits(last)) return last.id;
  const all = (await chrome.windows.getAll({ windowTypes: ['normal'] }).catch(() => [])).filter(fits);
  return (all.find((w) => w.focused) ?? all[0])?.id;
}

/** Keep the periodic check only while the setting is on (an alarm that does nothing still wakes the worker). */
export async function syncArchiveAlarm(): Promise<void> {
  const { autoArchive } = await loadSettings();
  const alarm = await chrome.alarms.get(ARCHIVE_ALARM);
  if (autoArchive && !alarm) await chrome.alarms.create(ARCHIVE_ALARM, { periodInMinutes: 5 });
  if (!autoArchive && alarm) await chrome.alarms.clear(ARCHIVE_ALARM);
}

/** Close tabs of one window for auto-archive; one that cannot be closed must not keep the others open. */
async function closeArchived(windowId: number, tabIds: number[]): Promise<void> {
  try {
    await closeTabs(windowId, tabIds);
    return;
  } catch (error) {
    void logError('auto-archive', error);
  }
  // A single failing id can fail the whole call. Retry one by one, but never empty the window that way.
  const remaining = await chrome.tabs.query({ windowId }).catch(() => []);
  const stillOpen = tabIds.filter((id) => remaining.some((tab) => tab.id === id));
  if (remaining.length <= stillOpen.length) return;
  for (const id of stillOpen) await chrome.tabs.remove(id).catch((error) => void logError('auto-archive', error));
}

/**
 * Auto-archive: put tabs nobody has looked at for the chosen time on the shelf and close them.
 * Does nothing unless the user turned it on. Returns how many tabs were archived.
 */
export function archiveIdleTabs(now: number = Date.now()): Promise<number> {
  return serial(async () => {
    const settings = await loadSettings();
    if (!settings.autoArchive) return 0;
    const idleMs = settings.autoArchiveAfterHours * 3_600_000;
    // Private tabs never reach the shared shelf, whatever the setting; a tab the browser marks as not
    // discardable (it is busy: a call, an upload, a form) is left alone as well.
    const pick = (tabs: chrome.tabs.Tab[]) =>
      pickIdleTabs(
        tabs.filter((tab) => !tab.incognito && tab.autoDiscardable !== false),
        now,
        idleMs,
      );
    const candidates = pick(await chrome.tabs.query({}));
    if (candidates.length === 0) return 0;

    // Time passed since the query (the queue, the storage lock): look again, and keep only the tabs that
    // are still open, still unvisited and still on the same page.
    const fresh = new Map((await chrome.tabs.query({})).map((tab) => [tab.id, tab]));
    const idle = pick(
      candidates.flatMap((tab) => {
        const current = fresh.get(tab.id);
        return current && current.lastAccessed === tab.lastAccessed && current.url === tab.url ? [current] : [];
      }),
    );
    if (idle.length === 0) return 0;

    try {
      await updateItem(stashedTabsItem, (list) =>
        idle.reduce(
          (acc, tab) =>
            addStashedTab(acc, { id: newId(), url: tab.url!, title: tab.title || tab.url!, savedAt: now, source: 'auto' }),
          list,
        ),
      );
    } catch (error) {
      void logError('auto-archive', error);
      return 0; // shelf full: leave the tabs open rather than lose them
    }

    const byWindow = new Map<number, number[]>();
    for (const tab of idle) byWindow.set(tab.windowId, [...(byWindow.get(tab.windowId) ?? []), tab.id!]);
    for (const [windowId, tabIds] of byWindow) await closeArchived(windowId, tabIds);
    return idle.length;
  });
}
