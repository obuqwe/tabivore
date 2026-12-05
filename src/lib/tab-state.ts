/**
 * Pure bookkeeping for "which tab opened which" and per-window recency.
 * Kept free of chrome.* so it is unit-tested; tabs.ts persists it.
 */

export const ORPHAN = -1;
const MRU_LIMIT = 20;

export interface TabState {
  /** tabId -> parent tabId, or ORPHAN when opened by a link but the parent is gone. */
  openers: Record<number, number>;
  /** windowId -> tab ids, most recently active first. */
  mru: Record<number, number[]>;
}

export function emptyState(): TabState {
  return { openers: {}, mru: {} };
}

export function addOpener(s: TabState, tabId: number, openerId: number): void {
  s.openers[tabId] = openerId === tabId ? ORPHAN : openerId;
}

/** True for tabs that were opened from another tab (link, window.open). */
export function isLinkOpened(s: TabState, tabId: number): boolean {
  return tabId in s.openers;
}

/** Parent tab id, or undefined when there is none (or it is gone). */
export function parentOf(s: TabState, tabId: number): number | undefined {
  const parent = s.openers[tabId];
  return parent === undefined || parent === ORPHAN ? undefined : parent;
}

export function touch(s: TabState, windowId: number, tabId: number): void {
  const list = (s.mru[windowId] ?? []).filter((id) => id !== tabId);
  list.unshift(tabId);
  s.mru[windowId] = list.slice(0, MRU_LIMIT);
}

/** Recently used tabs of a window, newest first, without `excludeTabId`. */
export function mruCandidates(s: TabState, windowId: number, excludeTabId: number): number[] {
  return (s.mru[windowId] ?? []).filter((id) => id !== excludeTabId);
}

/** Forget a closed tab; its children move up to the grandparent (or become orphans). */
export function removeTab(s: TabState, tabId: number): void {
  const grandparent = s.openers[tabId];
  delete s.openers[tabId];
  for (const key of Object.keys(s.openers)) {
    const child = Number(key);
    if (s.openers[child] === tabId) addOpener(s, child, grandparent ?? ORPHAN);
  }
  for (const key of Object.keys(s.mru)) {
    const windowId = Number(key);
    detachFromWindow(s, windowId, tabId);
  }
}

/** A tab id was swapped (prerender / discard): carry its relations over. */
export function replaceTab(s: TabState, oldId: number, newId: number): void {
  const parent = s.openers[oldId];
  if (parent !== undefined) {
    delete s.openers[oldId];
    addOpener(s, newId, parent);
  }
  for (const key of Object.keys(s.openers)) {
    const child = Number(key);
    if (s.openers[child] === oldId) addOpener(s, child, newId);
  }
  for (const key of Object.keys(s.mru)) {
    const windowId = Number(key);
    s.mru[windowId] = (s.mru[windowId] ?? []).map((id) => (id === oldId ? newId : id));
  }
}

/** Remove a tab from one window's recency list (it moved to another window). */
export function detachFromWindow(s: TabState, windowId: number, tabId: number): void {
  const remaining = (s.mru[windowId] ?? []).filter((id) => id !== tabId);
  if (remaining.length) s.mru[windowId] = remaining;
  else delete s.mru[windowId];
}
