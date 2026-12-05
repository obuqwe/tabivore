import { isStashableUrl, pickTabOnPage } from './shelf';

/** Go to the address in this tab; where the page cannot navigate itself, a new tab is opened instead. */
async function navigate(url: string, current?: chrome.tabs.Tab): Promise<void> {
  if (!/^https?:/i.test(url)) {
    if (current?.id !== undefined) {
      try {
        await chrome.tabs.update(current.id, { url });
        return;
      } catch {
        // The shelf tab closed meanwhile.
      }
    }
    await chrome.tabs.create({ url }).catch(() => {});
    return;
  }
  try {
    location.href = url;
  } catch {
    void chrome.tabs.create({ url }).catch(() => {});
  }
}

/**
 * A plain click on a link goes to the tab that already shows this very page (and this new tab page,
 * having done its job, closes); another page of the same site does not count. Modified clicks keep
 * the usual link behaviour, and so does a page that is not open yet. When the browser refuses a step,
 * the link is still followed (the click was already taken over, so it must not be left dead).
 */
export async function openOrSwitch(event: MouseEvent, url: string): Promise<void> {
  if (!isStashableUrl(url) || event.button > 1) return;
  if (event.button === 1 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    if (!/^https?:/i.test(url)) {
      event.preventDefault();
      await chrome.tabs.create({ url, active: event.shiftKey }).catch(() => {});
    }
    return;
  }
  event.preventDefault();
  let current: chrome.tabs.Tab | undefined;
  let match: chrome.tabs.Tab | undefined;
  try {
    const [here, open] = await Promise.all([chrome.tabs.getCurrent(), chrome.tabs.query({})]);
    current = here;
    match = pickTabOnPage(open, url, here?.id);
  } catch {
    await navigate(url, current);
    return;
  }
  if (match?.id === undefined) {
    await navigate(url, current);
    return;
  }
  try {
    await chrome.tabs.update(match.id, { active: true });
  } catch {
    await navigate(url, current);
    return;
  }
  try {
    await chrome.windows.update(match.windowId, { focused: true });
  } catch {
    // the tab is already active; only the window could not be raised
  }
  if (current?.id !== undefined) await chrome.tabs.remove(current.id).catch(() => {});
}
