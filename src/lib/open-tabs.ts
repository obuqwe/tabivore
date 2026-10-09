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
