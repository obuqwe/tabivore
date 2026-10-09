import { pickTabOnPage } from './shelf';

/**
 * A plain click on a link goes to the tab that already shows this very page (and this new tab page,
 * having done its job, closes); another page of the same site does not count. Modified clicks keep
 * the usual link behaviour, and so does a page that is not open yet.
 */
export async function openOrSwitch(event: MouseEvent, url: string): Promise<void> {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const [current, open] = await Promise.all([chrome.tabs.getCurrent(), chrome.tabs.query({})]);
  const match = pickTabOnPage(open, url, current?.id);
  if (match?.id === undefined) {
    location.href = url;
    return;
  }
  await chrome.tabs.update(match.id, { active: true });
  await chrome.windows.update(match.windowId, { focused: true });
  if (current?.id !== undefined) await chrome.tabs.remove(current.id);
}
