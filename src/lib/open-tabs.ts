import { isStashableUrl } from './shelf';

/** Open the addresses in background tabs, in order, and say how many were opened. */
export async function openUrls(urls: string[]): Promise<number> {
  let opened = 0;
  for (const url of urls) {
    if (!isStashableUrl(url)) continue;
    try {
      await chrome.tabs.create({ url, active: false });
      opened += 1;
    } catch {
      // a page the browser refuses to open is skipped; the rest still open
    }
  }
  return opened;
}

/** More tabs than this are opened only after the user confirms. */
export const OPEN_CONFIRM_AT = 20;

/** How many open tabs each group has (tabs outside a group, groupId -1, are not counted). */
export function countByGroup(tabs: Array<{ groupId?: number }>): Map<number, number> {
  const counts = new Map<number, number>();
  for (const tab of tabs) {
    const id = tab.groupId;
    if (id === undefined || id < 0) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
