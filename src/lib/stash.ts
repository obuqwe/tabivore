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

/** Hotkeys and menus have no window of their own, so confirm on the toolbar icon; a failure says why in the tooltip. */
function flashBadge(result: CommandResult) {
  const { ok } = result;
  void chrome.action.setBadgeBackgroundColor({ color: ok ? '#34a853' : '#d63e34' });
  void chrome.action.setBadgeText({ text: ok ? '✓' : '!' });
  if (ok) void syncActionTitle();
  else void chrome.action.setTitle({ title: `Tabivore: ${result.error || t('err.generic')}` });
  clearTimeout(badgeTimer); // an earlier flash must not wipe this one
  badgeTimer = setTimeout(() => {
    void chrome.action.setBadgeText({ text: '' });
    void syncActionTitle();
  }, ok ? OK_BADGE_MS : ERROR_BADGE_MS);
}

/** A stash operation: one at a time, with the outcome shown on the toolbar icon. */
function serialReported(run: () => Promise<CommandResult>): Promise<CommandResult> {
  return serial(async () => {
    // A failed write (storage full) happens before anything is closed, so nothing is lost; say so.
    const result = await run().catch((error): CommandResult => {
      void logError('stash', error);
      return fail(describeSaveError(error));
    });
    flashBadge(result);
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
  return serialReported(async () => {
    const tab = tabId === undefined ? await activeTab() : await chrome.tabs.get(tabId).catch(() => undefined);
    if (tab?.id === undefined || !isStashableUrl(tab.url)) return fail(t('err.cantStashTab'));
    if (tab.incognito) return fail(t('err.incognito'));

    const annotation = cleanAnnotation(extras);
    await updateItem(stashedTabsItem, (list) =>
      addStashedTab(list, {
        id: newId(),
        url: tab.url!,
        title: tab.title || tab.url!,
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
  });
}

/** Show on the page that the stash worked; false when it has no script to show it (browser pages, store). */
async function confirmOnPage(tabId: number): Promise<boolean> {
  const message: BackgroundMessage = { type: 'stashed' };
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
    await updateItem(stashedGroupsItem, (list) => saveGroup(list, saved));

    if (await shouldClose(closeTab)) {
      if (existingId) await updateItem(liveGroupsItem, ({ [existingId]: _gone, ...rest }) => rest);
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

    const windowId = (await chrome.windows.getLastFocused()).id;
    const tabIds: number[] = [];
    for (const [index, tab] of saved.tabs.entries()) {
      const created = await chrome.tabs.create({ url: tab.url, windowId, active: index === 0 });
      tabIds.push(created.id!);
    }
    const [firstId, ...otherIds] = tabIds;
    if (firstId === undefined) return fail(t('err.groupEmpty'));
    const groupId = await chrome.tabs.group({ tabIds: [firstId, ...otherIds], createProperties: { windowId } });
    await chrome.tabGroups.update(groupId, { title: saved.title, color: saved.color });
    await updateItem(liveGroupsItem, (live) => ({ ...live, [savedId]: groupId }));
    return { ok: true };
  });
}

/**
 * Auto-archive: put tabs nobody has looked at for the chosen time on the shelf and close them.
 * Does nothing unless the user turned it on. Returns how many tabs were archived.
 */
export function archiveIdleTabs(now: number = Date.now()): Promise<number> {
  return serial(async () => {
    const settings = await loadSettings();
    if (!settings.autoArchive) return 0;
    // Private tabs never reach the shared shelf, whatever the setting.
    const open = (await chrome.tabs.query({})).filter((tab) => !tab.incognito);
    const idle = pickIdleTabs(open, now, settings.autoArchiveAfterHours * 3_600_000);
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
    for (const [windowId, tabIds] of byWindow) await closeTabs(windowId, tabIds);
    return idle.length;
  });
}
