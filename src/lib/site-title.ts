import { hasHistoryAccess } from './history-suggest';
import { domainOf, pickOpenTab, shortTitle } from './shelf';

/**
 * The name of a site we already know something about: an open tab of it, one of the most
 * visited sites, or (with the optional permission) its pages in the history. Nothing is fetched
 * from the site itself, which would need access to every page. Undefined when there is nothing.
 */
export async function lookupSiteTitle(url: string): Promise<string | undefined> {
  const host = domainOf(url);

  // Each source may fail on its own (a tab that closed, the permission taken back); the next one is still tried.
  try {
    const tab = pickOpenTab(await chrome.tabs.query({}), url);
    if (tab?.title && tab.url) return shortTitle(tab.title, tab.url);
  } catch {
    /* no open tab to learn from */
  }

  try {
    const top = (await chrome.topSites.get()).find((site) => domainOf(site.url) === host && site.title);
    if (top) return shortTitle(top.title, top.url);
  } catch {
    /* no most visited list */
  }

  try {
    if (await hasHistoryAccess()) {
      const pages = (await chrome.history.search({ text: host, maxResults: 100, startTime: 0 })).filter(
        (page) => page.url && page.title && domainOf(page.url) === host,
      );
      // The front page names the site best; otherwise the most visited page.
      const best =
        pages.find((page) => new URL(page.url!).pathname === '/') ??
        pages.sort((a, b) => (b.visitCount ?? 0) - (a.visitCount ?? 0))[0];
      if (best) return shortTitle(best.title!, best.url!);
    }
  } catch {
    /* the history went away after the check */
  }
  return undefined;
}
