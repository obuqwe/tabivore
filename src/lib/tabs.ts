import type { BackgroundMessage } from './messages';
import {
  type TabState,
  ORPHAN,
  addOpener,
  detachFromWindow,
  emptyState,
  isLinkOpened,
  mruCandidates,
  parentOf,
  removeTab,
  replaceTab,
  touch,
} from './tab-state';

const KEY = 'tabState';

// The service worker sleeps and forgets everything, so state lives in storage.session.
// Every read-modify-write goes through one queue, otherwise concurrent tab events lose updates.
let queue: Promise<unknown> = Promise.resolve();

async function load(): Promise<TabState> {
  const stored = await chrome.storage.session.get(KEY);
  return (stored[KEY] as TabState | undefined) ?? emptyState();
}

function mutate(fn: (state: TabState) => void | Promise<void>): Promise<void> {
  const run = queue.then(async () => {
    const state = await load();
    await fn(state);
    await chrome.storage.session.set({ [KEY]: state });
  });
  queue = run.catch(() => {});
  return run;
}

export function onTabCreated(tab: chrome.tabs.Tab): Promise<void> {
  const { id, openerTabId } = tab;
  if (id === undefined || openerTabId === undefined) return Promise.resolve();
  return mutate((s) => addOpener(s, id, openerTabId));
}

export function onTabActivated(info: chrome.tabs.OnActivatedInfo): Promise<void> {
  return mutate((s) => touch(s, info.windowId, info.tabId));
}

export function onTabRemoved(tabId: number): Promise<void> {
  return mutate((s) => removeTab(s, tabId));
}

export function onTabReplaced(addedTabId: number, removedTabId: number): Promise<void> {
  return mutate((s) => replaceTab(s, removedTabId, addedTabId));
}

export function onTabDetached(tabId: number, info: chrome.tabs.OnDetachedInfo): Promise<void> {
  return mutate((s) => detachFromWindow(s, info.oldWindowId, tabId));
}

/** Catch up on tabs the worker missed while asleep (never overrides what is already known). */
export async function syncFromTabs(): Promise<void> {
  await mutate(async (s) => {
    const tabs = await chrome.tabs.query({});
    const live = new Map(tabs.map((tab) => [tab.id, tab.windowId]));
    for (const id of [...Object.keys(s.openers).map(Number), ...Object.values(s.openers)]) {
      if (id >= 0 && !live.has(id)) removeTab(s, id);
    }
    for (const [window, ids] of Object.entries(s.mru)) {
      for (const id of ids) if (live.get(id) !== Number(window)) detachFromWindow(s, Number(window), id);
    }
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      if (tab.openerTabId !== undefined && !isLinkOpened(s, tab.id)) {
        addOpener(s, tab.id, live.has(tab.openerTabId) ? tab.openerTabId : ORPHAN);
      }
      if (tab.active && !(s.mru[tab.windowId] ?? []).includes(tab.id)) {
        touch(s, tab.windowId, tab.id);
      }
    }
  });
}

export async function isClosable(tabId: number): Promise<boolean> {
  await queue;
  return isLinkOpened(await load(), tabId);
}

async function getTab(tabId: number | undefined): Promise<chrome.tabs.Tab | undefined> {
  if (tabId === undefined) return undefined;
  try {
    return await chrome.tabs.get(tabId);
  } catch {
    return undefined;
  }
}

/** Parent if it is still open, else the most recently used tab of the window, else a neighbour. */
async function pickTarget(state: TabState, tab: chrome.tabs.Tab): Promise<chrome.tabs.Tab | undefined> {
  const parent = await getTab(parentOf(state, tab.id!));
  if (parent && parent.id !== tab.id) return parent;

  for (const id of mruCandidates(state, tab.windowId, tab.id!)) {
    const candidate = await getTab(id);
    if (candidate && candidate.windowId === tab.windowId) return candidate;
  }

  const siblings = await chrome.tabs.query({ windowId: tab.windowId });
  return siblings.find((t) => t.id !== tab.id && t.index === tab.index - 1) ?? siblings.find((t) => t.id !== tab.id);
}

export interface ClosePlan {
  tab: chrome.tabs.Tab;
  target: chrome.tabs.Tab;
}

/** Decide where a swipe-close would land; undefined when the tab should stay. */
export async function planClose(tabId: number): Promise<ClosePlan | undefined> {
  await queue;
  const [tab, state] = await Promise.all([getTab(tabId), load()]);
  if (!tab || !isLinkOpened(state, tabId)) return undefined;

  const target = await pickTarget(state, tab);
  return target?.id === undefined ? undefined : { tab, target };
}

/** Activate the tab we came from, then close this one. */
export async function finishClose({ tab, target }: ClosePlan): Promise<void> {
  // Arm the parent while it is still hidden, so its first visible frame is already animating.
  // Pages we cannot script (chrome://, store) have no listener; that is fine.
  const message: BackgroundMessage = { type: 'reveal' };
  await chrome.tabs.sendMessage(target.id!, message, { frameId: 0 }).catch(() => {});
  try {
    await chrome.tabs.update(target.id!, { active: true });
    if (target.windowId !== tab.windowId) await chrome.windows.update(target.windowId, { focused: true });
  } catch {
    if (!(await chrome.tabs.query({ windowId: tab.windowId })).some((other) => other.id !== tab.id)) return;
  }
  await chrome.tabs.remove(tab.id!);
}
