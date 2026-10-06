const PERMISSION: chrome.permissions.Permissions = { permissions: ['history'] };

export const hasHistoryAccess = (): Promise<boolean> => chrome.permissions.contains(PERMISSION);

/** Must be called from a click: Chrome shows its own confirmation. */
export const requestHistoryAccess = (): Promise<boolean> => chrome.permissions.request(PERMISSION);

/** History pages matching what is typed (address or title). Needs the permission. */
export function searchHistory(text: string): Promise<chrome.history.HistoryItem[]> {
  return chrome.history.search({ text, maxResults: 150, startTime: 0 });
}
