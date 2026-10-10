const PERMISSION: chrome.permissions.Permissions = { permissions: ['history'] };

/** Is the optional history permission granted now? False when it cannot be asked (the API is gone after a revoke). */
export async function hasHistoryAccess(): Promise<boolean> {
  try {
    return (await chrome.permissions.contains(PERMISSION)) && typeof chrome.history?.search === 'function';
  } catch {
    return false;
  }
}

/** Must be called from a click: Chrome shows its own confirmation. */
export const requestHistoryAccess = (): Promise<boolean> => chrome.permissions.request(PERMISSION);

/** History pages matching what is typed (address or title). Needs the permission; none without it. */
export async function searchHistory(text: string): Promise<chrome.history.HistoryItem[]> {
  if (!(await hasHistoryAccess())) return [];
  return chrome.history.search({ text, maxResults: 150, startTime: 0 });
}
