import { hasShelfParam, SHELF_PARAM } from './new-tab-choice';
import { loadSettings } from './storage';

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
export function findPageTab<T extends TabLike>(tabs: T[], pageUrl: string, chromiumShelf = false): T | undefined {
  const target = bare(pageUrl);
  return tabs
    .filter((tab) => {
      const url = tab.url || tab.pendingUrl || '';
      return tab.id !== undefined && (bare(url) === target || (chromiumShelf && url === 'chrome://newtab/'));
    })
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}

/** True only for a fresh install: not an update, not a browser update, not a reload from the developer tools. */
export const isFirstInstall = (details: { reason: string }): boolean => details.reason === 'install';

/**
 * Opens one of our pages in a new tab, or switches to the tab that already shows it. It goes straight to the
 * extension's own address, so it works even when the user brought back the browser's standard new tab page.
 */
export async function openOwnPage(page: OwnPage, incognito = chrome.extension?.inIncognitoContext === true): Promise<void> {
  const url = chrome.runtime.getURL(`/${page}.html`);
  // The query keeps the shelf on screen when new tabs are left to the browser's own page; then a plain new tab
  // of ours (an empty page in Firefox) is not the shelf and must not be the tab we switch to.
  const shelf = page === 'newtab';
  const plainCounts = !shelf || (await loadSettings()).showShelfOnNewTab;
  const tabs = (await chrome.tabs.query({})).filter((tab) => !!tab.incognito === incognito && (plainCounts || hasShelfParam(tab.url || tab.pendingUrl || '')));
  const existing = findPageTab(tabs, url, shelf && plainCounts && !import.meta.env.FIREFOX);
  const opened = shelf ? `${url}?${SHELF_PARAM}` : url;
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) await chrome.windows.update(existing.windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url: opened });
}
