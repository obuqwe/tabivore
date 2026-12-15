import { withLock } from './lock';
import { syncActionTitle } from './action';
import { logError } from './error-log';
import type { BackgroundMessage, CommandResult } from './messages';
import { closeDelayAfterStash } from './motion';
import {
  addStashedTab,
  cleanAnnotation,
  describeSaveError,
  isGroupColor,
  isSamePage,
  isStashableUrl,
  linkTitle,
  newId,
  pickIdleTabs,
  saveGroup,
  type StashedGroup,
  type StashedTab,
  restoreRemoved,
} from './shelf';
import { findSavedGroup, isLoading, snapshotGroup, syncedGroup, type GroupSnapshot } from './group-sync';
import { ensureLocale } from './locale-prefs';
import { rememberTabIcons } from './site-icons';
import { loadSettings } from './storage';
import { t } from './t';
import { detachedGroupsItem, liveGroupsItem, stashedGroupsItem, stashedTabsItem, updateItem } from './shelf-storage';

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

/**
 * Close the tabs `pick` chooses among those of one window. `pick` is asked again before each retry, so a tab that
 * changed meanwhile stays open. Closing every tab of a window closes the window, so a fresh tab is left behind.
 * Never throws (what is closed here was saved first): returns the ids of the tabs that are closed now.
 */
async function closeInWindow(
  windowId: number,
  pick: (tabs: chrome.tabs.Tab[]) => chrome.tabs.Tab[],
  scope: string,
): Promise<number[]> {
  const query = () => chrome.tabs.query({ windowId }).catch((): chrome.tabs.Tab[] => []);
  const isOpen = (id: number) => chrome.tabs.get(id).then((tab) => !!tab, () => false);
  const inspect = async (): Promise<number[]> => {
    const remaining = await query();
    const ids = pick(remaining).map((tab) => tab.id!);
    if (!ids.length || remaining.length !== ids.length) return ids;
    try {
      await chrome.tabs.create({ windowId, active: true });
    } catch (error) {
      // The window closed meanwhile, or takes no new tab: closing its last tabs would close it (or the browser).
      void logError(scope, error);
      return [];
    }
    return pick(await query()).map((tab) => tab.id!);
  };
  const ids = await inspect();
  if (!ids.length) return [];
  try {
    await chrome.tabs.remove(ids);
    return ids;
  } catch (error) {
    void logError(scope, error);
  }
  // Bulk removal may already have closed some tabs. Recheck each survivor on a fresh look before closing it alone.
  const closed: number[] = [];
  for (const id of ids) {
    if (!(await isOpen(id))) {
      closed.push(id);
      continue;
    }
    if (!(await inspect()).includes(id)) continue; // used, pinned or moved meanwhile: it stays open
    const done = await chrome.tabs.remove(id).then(
      () => true,
      async (failure) => {
        void logError(scope, failure);
        return !(await isOpen(id));
      },
    );
    if (done) closed.push(id);
  }
  return closed;
}

/** Close the given tabs of a window after stashing them; returns the ids that are closed now. */
function closeTabs(windowId: number, tabIds: number[]): Promise<number[]> {
  return closeInWindow(windowId, (tabs) => tabs.filter((tab) => tab.id !== undefined && tabIds.includes(tab.id)), 'stash');
}

/** Remember that a full card is not tied to a partial live group, and drop any stale tie to it. */
async function detachGroup(savedId: string): Promise<void> {
  await updateItem(detachedGroupsItem, (ids) => (ids.includes(savedId) ? ids : [...ids, savedId]));
  await updateItem(liveGroupsItem, (live) => {
    if (!(savedId in live)) return live;
    const { [savedId]: _old, ...rest } = live;
    return rest;
  });
}

/** Tie a complete live group to its card; an explicit restore or stash makes it eligible again. */
async function linkGroup(savedId: string, groupId: number): Promise<void> {
  await updateItem(liveGroupsItem, (live) => (live[savedId] === groupId ? live : { ...live, [savedId]: groupId }));
  await updateItem(detachedGroupsItem, (ids) => (ids.includes(savedId) ? ids.filter((id) => id !== savedId) : ids));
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
export async function stashTab(tabId?: number, extras: StashExtras = {}, closeTab?: boolean): Promise<CommandResult> {
  const { noteUnavailable, ...annotationParts } = extras;
  // The tab the stash was asked for, once known: its page is told when the stash fails.
  const target: { tab?: number } = {};
  const result = await serialReported(
    async () => {
      const tab = tabId === undefined ? await activeTab() : await chrome.tabs.get(tabId).catch(() => undefined);
      target.tab = tab?.id;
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
      void rememberTabIcons([tab]);
      const confirmed = await confirmOnPage(tab.id);
      if (await shouldClose(closeTab)) {
        await new Promise((resolve) => setTimeout(resolve, closeDelayAfterStash(confirmed)));
        await closeTabs(tab.windowId, [tab.id]);
      }
      return { ok: true };
    },
    () => (noteUnavailable ? t('err.noteSkipped') : undefined),
  );
  const notice = failureNotice(result);
  if (notice && target.tab !== undefined) void tellPage(target.tab, notice);
  return result;
}

/** What the page of a tab is told when stashing it failed; nothing when it worked (the page gets 'stashed' instead). */
export function failureNotice(result: CommandResult): BackgroundMessage | undefined {
  return result.ok ? undefined : { type: 'stash-failed', text: result.error || t('err.generic') };
}

/** Send a message to the page of a tab; false when it has no script to hear it (browser pages, store). */
function tellPage(tabId: number, message: BackgroundMessage): Promise<boolean> {
  return chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).then(
    () => true,
    () => false,
  );
}

/** Show on the page that the stash worked. */
function confirmOnPage(tabId: number): Promise<boolean> {
  return tellPage(tabId, { type: 'stashed', label: t('note.tabStashed') });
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

function completeMatch(snapshot: GroupSnapshot, saved: StashedGroup[], excluded: Set<string>) {
  const id = findSavedGroup(snapshot, saved, excluded);
  if (!id) return;
  const addresses = new Set(snapshot.tabs.map((tab) => tab.url));
  return saved.find((card) => card.id === id && card.tabs.every((tab) => addresses.has(tab.url)))?.id;
}

/** Resolve a native reopen before the debounced group sync has run. Never guess from a title alone. */
async function openGroupId(card: StashedGroup, saved: StashedGroup[]): Promise<number | undefined> {
  const links = await liveGroupsItem.getValue();
  const linked = links[card.id];
  if (linked !== undefined && (await chrome.tabs.query({ groupId: linked })).length) return linked;
  const detached = await detachedGroupsItem.getValue();
  const excluded = new Set([...Object.keys(links), ...detached]);
  if (detached.includes(card.id) || !card.title) return;
  excluded.delete(card.id);
  const matches: number[] = [];
  for (const group of await chrome.tabGroups.query({ title: card.title, color: card.color as chrome.tabGroups.Color })) {
    if (Object.values(links).includes(group.id)) continue;
    const tabs = await chrome.tabs.query({ groupId: group.id });
    if (tabs.some((tab) => tab.incognito)) continue;
    if (completeMatch(snapshotGroup(group, tabs), saved, excluded) === card.id) matches.push(group.id);
  }
  if (matches.length === 1) {
    await linkGroup(card.id, matches[0]!);
    return matches[0];
  }
}

/** Move the clicked tab to an open group, or append its URL to a closed shelf card without opening it. */
export function addToGroup(tabId: number, destination: string): Promise<CommandResult> {
  return serialReported(async () => {
    const tab = await chrome.tabs.get(tabId);
    if (tab.incognito) return fail(t('err.incognito'));
    const url = tab.pendingUrl || tab.url;
    if (!isStashableUrl(url)) return fail(t('err.cantStashTab'));
    const saved = await stashedGroupsItem.getValue();
    let groupId: number | undefined;
    let savedId: string | undefined;
    if (destination.startsWith('saved:')) {
      const card = saved.find((item) => item.id === destination.slice(6));
      if (!card) return fail(t('err.groupDeleted'));
      savedId = card.id;
      groupId = await openGroupId(card, saved);
    } else if (/^live:\d+$/.test(destination)) {
      groupId = Number(destination.slice(5));
      const links = await liveGroupsItem.getValue();
      savedId = Object.keys(links).find((id) => links[id] === groupId);
    } else return fail(t('err.groupClosed'));

    if (groupId !== undefined) {
      const members = await chrome.tabs.query({ groupId });
      if (!members.length) return fail(t('err.groupClosed'));
      if (members.some((item) => item.incognito)) return fail(t('err.incognito'));
      if (tab.groupId !== groupId) await chrome.tabs.group({ groupId, tabIds: [tabId] });
    }
    if (savedId !== undefined) {
      let missing = false;
      await updateItem(stashedGroupsItem, (list) => {
        const card = list.find((item) => item.id === savedId);
        if (!card) { missing = true; return list; }
        if (card.tabs.some((item) => isSamePage(item.url, url) || item.url === url)) return list;
        return saveGroup(list, { ...card, savedAt: Date.now(), tabs: [...card.tabs, { url, title: tab.title || url }] });
      });
      if (missing) return fail(t('err.groupDeleted'));
      void rememberTabIcons([tab]);
    }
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
    const tabs = inGroup.filter((tab) => isStashableUrl(tab.url || tab.pendingUrl));
    if (tabs.length === 0) return fail(t('err.noStashableInGroup'));

    // A group restored from the shelf updates its own card instead of adding a duplicate.
    const live = await liveGroupsItem.getValue();
    let existingId = Object.keys(live).find((savedId) => live[savedId] === id);
    if (!existingId && group.title) {
      // Chrome can reopen a group with a new id before the delayed sync drops the old one.
      const candidate = completeMatch(snapshotGroup(group, tabs), await stashedGroupsItem.getValue(),
        new Set(await detachedGroupsItem.getValue()));
      if (candidate) {
        const previous = live[candidate];
        if (previous === undefined || !(await chrome.tabs.query({ groupId: previous })).length) existingId = candidate;
      }
    }
    const saved: StashedGroup = {
      id: existingId ?? newId(),
      title: group.title ?? '', // an unnamed group stays unnamed; the shelf words it in the current language
      color: isGroupColor(group.color) ? group.color : 'grey',
      tabs: tabs.map((tab) => ({ url: tab.url || tab.pendingUrl!, title: tab.title || tab.url || tab.pendingUrl! })),
      savedAt: Date.now(),
    };
    // Stashing a group again keeps what the user did to its card (pinning), so read it under the lock.
    await updateItem(stashedGroupsItem, (list) => {
      const pinned = list.find((g) => g.id === saved.id)?.pinned;
      return saveGroup(list, pinned ? { ...saved, pinned } : saved);
    });
    void rememberTabIcons(tabs);

    if (await shouldClose(closeTab)) {
      // Tabs that cannot be stashed (browser pages), or that would not close, keep the group open.
      const closed = await closeTabs(group.windowId, tabs.map((tab) => tab.id!));
      const allClosed = tabs.length === inGroup.length && closed.length === tabs.length;
      if (existingId && allClosed) await updateItem(liveGroupsItem, ({ [existingId]: _gone, ...rest }) => rest);
      else if (!allClosed) {
        // A failed close can leave the entire group intact. Only keep syncing a verified complete group.
        const remaining = closed.length ? [] : await chrome.tabs.query({ groupId: id }).catch(() => []);
        const remainingUrls = new Map(remaining.map((tab) => [tab.id, tab.url || tab.pendingUrl]));
        if (tabs.every((tab) => remainingUrls.get(tab.id) === (tab.url || tab.pendingUrl))) {
          await linkGroup(saved.id, id);
        } else await detachGroup(saved.id);
      }
    } else {
      // Still open: tie the card to this group so stashing again updates it and "Открыть" finds it.
      await linkGroup(saved.id, id);
    }
    return { ok: true };
  });
}

/** Open a stashed group as a real Chrome tab group with its saved title and color. */
export function restoreGroup(savedId: string, mode: 'ask' | 'tabs' | 'group' = 'group'): Promise<CommandResult> {
  return serial(async () => {
    const cards = await stashedGroupsItem.getValue();
    const saved = cards.find((g) => g.id === savedId);
    if (!saved) return fail(t('err.groupDeleted'));

    // Already open: just bring it forward.
    let liveId: number | undefined;
    try {
      liveId = await openGroupId(saved, cards);
    } catch (error) {
      void logError('restore-group', error);
      return fail(t('err.restoreFailed'));
    }
    if (liveId !== undefined) {
      const open = await chrome.tabs.query({ groupId: liveId }).catch(() => []);
      const first = open[0];
      if (first?.id !== undefined) {
        try {
          await chrome.tabGroups.update(liveId, { collapsed: false });
          await chrome.windows.update(first.windowId, { focused: true });
          await chrome.tabs.update(first.id, { active: true });
          return { ok: true };
        } catch {
          // The live group closed during focus. Restore its saved tabs below.
        }
      }
    }

    // Firefox does not let an extension open file:// pages, so a group of only those has nothing to open there.
    const stashable = saved.tabs.map((tab) => tab.url).filter(isStashableUrl);
    const urls = stashable.filter((url) => !(import.meta.env.FIREFOX && /^file:/i.test(url)));
    if (urls.length === 0) return fail(t('err.groupEmpty'));

    if (mode === 'ask') return { ok: true, chooseGroupMode: true };
    const created: number[] = [];
    try {
      let windowId = await pickNormalWindow();
      if (windowId !== undefined) await chrome.windows.update(windowId, { focused: true }).catch(() => {});
      for (const url of urls) {
        if (windowId === undefined) {
          // No ordinary window to put them in (only private or app windows): open one.
          const win: chrome.windows.Window | undefined = await chrome.windows.create({ url, focused: true, incognito: false });
          windowId = win?.id;
          const first = win?.tabs?.[0]?.id;
          if (windowId === undefined || first === undefined) throw new Error('window not created');
          created.push(first);
        } else {
          const tab = await chrome.tabs.create({ url, windowId, active: created.length === 0 });
          if (tab.id === undefined) throw new Error('tab not created');
          created.push(tab.id);
        }
      }
      if (mode === 'tabs') return { ok: true };
      const [head, ...rest] = created;
      if (head === undefined) throw new Error('nothing was opened');
      const groupId: number = await chrome.tabs.group({ tabIds: [head, ...rest], createProperties: { windowId } });
      await chrome.tabGroups.update(groupId, { title: saved.title, color: saved.color });
      // A partial restore keeps the full card. Sync must neither overwrite the skipped links nor reattach it.
      if (urls.length === stashable.length) await linkGroup(savedId, groupId);
      else await detachGroup(savedId);
    } catch (error) {
      void logError('restore-group', error);
      await Promise.all(created.map((id) => chrome.tabs.remove(id).catch(() => {})));
      return fail(t('err.restoreFailed'));
    }
    return { ok: true };
  });
}

/**
 * Keep saved groups in step with the open groups they are tied to (the "syncGroups" setting): added, closed
 * and moved tabs, the name and the color. A group that is gone (closed, or its window) is untied and its card
 * keeps the last state; after a browser restart gives the groups new ids, each is tied again to its card.
 */
export function syncLiveGroups(now: number = Date.now()): Promise<void> {
  return serial(() => withLock('group-sync', async () => {
    if (!(await loadSettings()).syncGroups) return;
    const saved = await stashedGroupsItem.getValue();
    const live = await liveGroupsItem.getValue();
    if (saved.length === 0 && Object.keys(live).length === 0) return;

    const open = await chrome.tabGroups.query({}).catch(() => undefined);
    if (!open) return;
    const detached = await detachedGroupsItem.getValue();
    const detachedIds = new Set(detached);
    const openIds = new Set(open.map((group) => group.id));
    const savedIds = new Set(saved.map((group) => group.id));
    // Ties to groups that closed, deleted cards, or incomplete groups are dropped.
    const links: Record<string, number> = Object.fromEntries(
      Object.entries(live).filter(([savedId, groupId]) => openIds.has(groupId) && savedIds.has(savedId) && !detachedIds.has(savedId)),
    );

    const snapshots = new Map<string, GroupSnapshot>();
    const candidates = new Map<string, { id: number; snapshot: GroupSnapshot } | null>();
    const excluded = new Set([...Object.keys(links), ...detachedIds]);
    for (const group of open) {
      const tabs = await chrome.tabs.query({ groupId: group.id }).catch(() => []);
      if (tabs.length === 0 || tabs.some((tab) => tab.incognito)) continue; // private tabs never reach the shelf
      const snapshot = snapshotGroup(group, tabs);
      let savedId = Object.keys(links).find((id) => links[id] === group.id);
      // Still loading (a restore just opened it): the card waits, the end of the load asks again (background.ts).
      if (isLoading(tabs)) continue;
      if (savedId === undefined) {
        savedId = completeMatch(snapshot, saved, excluded);
        if (savedId === undefined) continue;
        // Two open copies of the same native group are ambiguous until the user picks one.
        candidates.set(savedId, candidates.has(savedId) ? null : { id: group.id, snapshot });
      } else snapshots.set(savedId, snapshot);
      void rememberTabIcons(tabs);
    }

    for (const [savedId, candidate] of candidates) {
      if (!candidate) continue;
      links[savedId] = candidate.id;
      snapshots.set(savedId, candidate.snapshot);
    }
    const changed = saved.some((group) => {
      const snapshot = snapshots.get(group.id);
      return snapshot !== undefined && syncedGroup(group, snapshot, now) !== undefined;
    });
    if (changed) {
      try {
        await updateItem(stashedGroupsItem, (list) =>
          list.map((group) => {
            const snapshot = snapshots.get(group.id);
            return (snapshot && syncedGroup(group, snapshot, now)) || group;
          }),
        );
      } catch (error) {
        void logError('group-sync', error); // shelf full: the card keeps its last state
      }
    }
    const sameLinks =
      Object.keys(links).length === Object.keys(live).length && Object.entries(links).every(([id, groupId]) => live[id] === groupId);
    if (!sameLinks) await updateItem(liveGroupsItem, () => links);
  }));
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
export function syncArchiveAlarm(): Promise<void> {
  return withLock('alarm:auto-archive', async () => {
    const { autoArchive } = await loadSettings();
    const alarm = await chrome.alarms.get(ARCHIVE_ALARM);
    if (autoArchive && !alarm) await chrome.alarms.create(ARCHIVE_ALARM, { periodInMinutes: 5 });
    if (!autoArchive && alarm) await chrome.alarms.clear(ARCHIVE_ALARM);
  });
}

const STARTED_KEY = 'browserStartedAt';

/** Note when the browser started (storage.session is emptied when it closes). */
export const markBrowserStart = (now: number = Date.now()): Promise<void> => chrome.storage.session.set({ [STARTED_KEY]: now });

/**
 * When this browser session started. Unknown (the extension was installed or updated meanwhile): from now on,
 * which only makes auto-archive wait longer once. 0 when storage cannot be read, as before this was kept.
 */
async function browserStartedAt(now: number): Promise<number> {
  try {
    const stored = (await chrome.storage.session.get(STARTED_KEY))[STARTED_KEY];
    if (typeof stored === 'number') return stored;
    await markBrowserStart(now);
    return now;
  } catch {
    return 0;
  }
}

/** Ask the page whether the user typed something there that is not saved; a page without our script says no. */
function hasUnsavedInput(tabId: number): Promise<boolean> {
  const message: BackgroundMessage = { type: 'has-unsaved-input' };
  return chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).then(
    (answer) => answer === true,
    () => false,
  );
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
    const started = await browserStartedAt(now);
    // Private tabs never reach the shared shelf, whatever the setting; a tab that was marked as not to be
    // discarded (by the user or another extension) is left alone as well.
    const pick = (tabs: chrome.tabs.Tab[]) =>
      pickIdleTabs(
        tabs.filter((tab) => !tab.incognito && tab.autoDiscardable !== false),
        now,
        idleMs,
        started,
      );
    const candidates = pick(await chrome.tabs.query({}));
    if (candidates.length === 0) return 0;

    const busy = await Promise.all(candidates.map((tab) => hasUnsavedInput(tab.id!)));
    const ready = candidates.filter((_, i) => !busy[i]);
    if (!ready.length) return 0;
    const candidatesById = new Map(ready.map((tab) => [tab.id, tab]));
    function unchanged(live: chrome.tabs.Tab[]) {
      return pick(live).filter((tab) => {
        const before = candidatesById.get(tab.id);
        return before && before.lastAccessed === tab.lastAccessed && before.url === tab.url
          && before.windowId === tab.windowId && (!tab.pendingUrl || tab.pendingUrl === tab.url);
      });
    }
    let idle: chrome.tabs.Tab[] = [];
    let before: StashedTab[] = [];
    let written: StashedTab[] = [];
    try {
      await updateItem(stashedTabsItem, async (list) => {
        idle = unchanged(await chrome.tabs.query({}));
        if (!idle.length) return list; // nothing left to archive: no write
        before = list;
        written = idle.reduce((acc, tab) => addStashedTab(acc, {
          id: newId(), url: tab.url!, title: tab.title || tab.url!, savedAt: now, source: 'auto',
        }), list);
        return written;
      });
    } catch (error) {
      void logError('auto-archive', error);
      return 0;
    }
    if (!idle.length) return 0;
    // Only close tabs present in the committed snapshot. A tab may change while storage is writing it.
    const committed = new Set(idle.map((tab) => tab.id));
    const archived = new Set<number>();
    for (const windowId of new Set(idle.map((tab) => tab.windowId))) {
      // One tab that cannot be closed must not keep the others open; only the ones really closed count as archived.
      const ids = await closeInWindow(windowId, (live) => unchanged(live).filter((tab) => committed.has(tab.id)), 'auto-archive');
      for (const id of ids) archived.add(id);
    }
    const kept = idle.filter((tab) => archived.has(tab.id!));
    void rememberTabIcons(kept);
    if (kept.length < idle.length) {
      const stale = new Set(idle.map((tab) => tab.url));
      for (const tab of kept) stale.delete(tab.url); // two tabs can share an address
      const snapshots = new Map(written.filter((tab) => stale.has(tab.url)).map((tab) => [tab.id, JSON.stringify(tab)]));
      await updateItem(stashedTabsItem, (list) => {
        const rollback = new Set(list.filter((tab) => snapshots.get(tab.id) === JSON.stringify(tab)).map((tab) => tab.id));
        const removed = before.flatMap((item, index) => rollback.has(item.id) ? [{ item, index }] : []);
        return restoreRemoved(list.filter((tab) => !rollback.has(tab.id)), removed);
      }, { skipRoomCheck: true });
    }
    return kept.length;
  });
}
