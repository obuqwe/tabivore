/**
 * Edits of stashed entries that are checked against what is stored at the moment of the write: a form was
 * opened for one thing, and by the time it is saved the list may be another (an entry removed, links moved).
 * All are pure, so they run inside updateItem.
 */
import { addNote, domainOf, setAnnotationNote, type StashedGroup, type StashedGroupTab, type StashedTab } from './shelf';

export type EditStatus = 'ok' | 'missing' | 'changed';

/**
 * Change one link of a group. The link is the one at `index` if it still has the address `expectedUrl`,
 * else the one with that address; when it is nowhere the group is left alone.
 */
export function applyGroupLinkEdit(
  list: StashedGroup[],
  groupId: string,
  index: number,
  expectedUrl: string,
  link: StashedGroupTab,
): { list: StashedGroup[]; status: EditStatus } {
  const group = list.find((g) => g.id === groupId);
  if (!group) return { list, status: 'missing' };
  const at = group.tabs[index]?.url === expectedUrl ? index : group.tabs.findIndex((tab) => tab.url === expectedUrl);
  if (at === -1) return { list, status: 'changed' };
  return {
    list: list.map((g) => (g.id === groupId ? { ...g, tabs: g.tabs.map((tab, i) => (i === at ? link : tab)) } : g)),
    status: 'ok',
  };
}

/**
 * Write a note on a tab: a new one, or the note of the annotation at `at` provided it is still the one the
 * editor was opened on (the same quote). Otherwise nothing is written and the caller keeps the text.
 */
export function applyNoteEdit(
  list: StashedTab[],
  tabId: string,
  at: number | 'new',
  expectedQuote: string | undefined,
  text: string,
): { list: StashedTab[]; status: EditStatus } {
  const tab = list.find((x) => x.id === tabId);
  if (!tab) return { list, status: 'missing' };
  if (at !== 'new') {
    const annotation = tab.annotations?.[at];
    if (!annotation || (annotation.quote ?? '') !== (expectedQuote ?? '')) return { list, status: 'changed' };
  }
  return {
    list: list.map((x) => (x.id === tabId ? (at === 'new' ? addNote(x, text) : setAnnotationNote(x, at, text)) : x)),
    status: 'ok',
  };
}

/** Where the editor is after annotation `removedAt` of tab `tabId` was removed: closed, moved up one, or untouched. */
export function editingAfterRemoval<T extends { id: string; at: number | 'new' }>(editing: T | null, tabId: string, removedAt: number): T | null {
  if (!editing || editing.id !== tabId || editing.at === 'new' || editing.at < removedAt) return editing;
  if (editing.at === removedAt) return null;
  return { ...editing, at: editing.at - 1 };
}

const TRACKING_PARAM = /^(utm_.+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|yclid|twclid|ttclid|li_fat_id|mc_cid|mc_eid|igshid|_ga|_gl|si)$/i;

/**
 * A key under which two addresses are equal exactly when isSamePage says they are the same page
 * (the test keeps them in step), so many addresses can be looked up in one pass. Undefined for
 * addresses that are not web pages.
 */
export function pageKey(url: string): string | undefined {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return undefined;
    const query = [...u.searchParams]
      .filter(([key]) => !TRACKING_PARAM.test(key))
      .map(([key, value]) => `${key}=${value}`)
      .sort()
      .join('&');
    const route = /^#!?\//.test(u.hash) ? u.hash : '';
    return [domainOf(url), u.port, u.pathname.replace(/\/+$/, '') || '/', query, route].join('\n');
  } catch {
    return undefined;
  }
}

/** Page key -> titles of the groups holding that page (in the order of the groups, once per group), built in one pass. */
export function groupNamesByPage(groups: StashedGroup[], untitled: string): Map<string, string> {
  const names = new Map<string, string[]>();
  for (const group of groups) {
    const title = group.title || untitled;
    const seen = new Set<string>();
    for (const tab of group.tabs) {
      const key = pageKey(tab.url);
      if (key === undefined || seen.has(key)) continue;
      seen.add(key);
      names.set(key, [...(names.get(key) ?? []), title]);
    }
  }
  return new Map([...names].map(([key, list]) => [key, list.join(', ')]));
}
