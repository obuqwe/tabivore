/**
 * Keeping a saved group in step with the open tab group it is tied to. Free of chrome.* so it is unit-tested;
 * stash.ts reads the browser and writes the shelf.
 */
import { domainOf, isGroupColor, isStashableUrl, type GroupColor, type StashedGroup, type StashedGroupTab } from './shelf';

/** What the shelf keeps of an open group: its name, color and the tabs that can be saved, in order. */
export interface GroupSnapshot {
  title: string;
  color: GroupColor;
  tabs: StashedGroupTab[];
}

export function snapshotGroup(
  group: { title?: string; color: string },
  tabs: { url?: string; pendingUrl?: string; title?: string }[],
): GroupSnapshot {
  // A tab that has only begun to load has no `url` yet, only the address it is going to.
  const links = tabs.flatMap((tab) => {
    const url = tab.url || tab.pendingUrl;
    return isStashableUrl(url) ? [{ url, title: tab.title || url }] : [];
  });
  return { title: group.title ?? '', color: isGroupColor(group.color) ? group.color : 'grey', tabs: links };
}

/** Does any tab of the group still load? Its title is not final yet (and may turn into an error page's). */
export const isLoading = (tabs: { status?: string }[]): boolean => tabs.some((tab) => tab.status === 'loading');

/** A title that says nothing more than the address: what a page without a title, or an error page, gets. */
function isBareTitle(title: string, url: string): boolean {
  if (!title || title === url) return true;
  try {
    const { host, hostname } = new URL(url);
    return title === host || title === hostname || title === domainOf(url);
  } catch {
    return false;
  }
}

/**
 * The saved group after the open one changed, or undefined when there is nothing to write. A group left with
 * no tabs that can be saved (only browser pages, or its last page just closed) keeps what the shelf had.
 */
export function syncedGroup(saved: StashedGroup, live: GroupSnapshot, now: number): StashedGroup | undefined {
  if (live.tabs.length === 0) return undefined;
  // A page opened offline (or failing) shows only its address as the title: the saved name is better.
  const tabs = live.tabs.map((tab) => {
    if (!isBareTitle(tab.title, tab.url)) return tab;
    const before = saved.tabs.find((old) => old.url === tab.url);
    return before ? { ...tab, title: before.title } : tab;
  });
  const same =
    saved.title === live.title &&
    saved.color === live.color &&
    saved.tabs.length === tabs.length &&
    saved.tabs.every((tab, i) => tab.url === tabs[i]!.url && tab.title === tabs[i]!.title);
  return same ? undefined : { ...saved, ...live, tabs, savedAt: now };
}

/**
 * The saved group an open one was restored from, found again after a browser restart gave it a new id:
 * the same name and color, and at least half of the saved addresses open in it. Only an unambiguous match counts.
 */
export function findSavedGroup(live: GroupSnapshot, saved: StashedGroup[], linked: ReadonlySet<string>): string | undefined {
  if (!live.title) return undefined; // unnamed groups are too alike to tell apart
  const open = new Set(live.tabs.map((tab) => tab.url));
  const matches = saved.filter((group) => {
    if (linked.has(group.id) || group.title !== live.title || group.color !== live.color || group.tabs.length === 0) return false;
    const shared = group.tabs.filter((tab) => open.has(tab.url)).length;
    return shared * 2 >= group.tabs.length;
  });
  return matches.length === 1 ? matches[0]!.id : undefined;
}
