/** Our own pages that can be opened on purpose, whatever the browser uses as its new tab page. */
export type OwnPage = 'newtab' | 'welcome';

interface TabLike {
  id?: number;
  windowId?: number;
  url?: string;
  pendingUrl?: string;
  lastAccessed?: number;
}

const bare = (url: string): string => url.replace(/[?#].*$/, '');

/** The most recently used tab that already shows `pageUrl` (a query or hash does not matter). */
export function findPageTab<T extends TabLike>(tabs: T[], pageUrl: string): T | undefined {
  const target = bare(pageUrl);
  return tabs
    .filter((tab) => tab.id !== undefined && bare(tab.url || tab.pendingUrl || '') === target)
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}

/** True only for a fresh install: not an update, not a browser update, not a reload from the developer tools. */
export const isFirstInstall = (details: { reason: string }): boolean => details.reason === 'install';

/**
 * Opens one of our pages in a new tab, or switches to the tab that already shows it. It goes straight to the
 * extension's own address, so it works even when the user brought back the browser's standard new tab page.
 */
export async function openOwnPage(page: OwnPage): Promise<void> {
  const url = chrome.runtime.getURL(`/${page}.html`);
  const existing = findPageTab(await chrome.tabs.query({}), url);
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) await chrome.windows.update(existing.windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url });
}
