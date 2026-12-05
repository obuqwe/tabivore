/**
 * Bytes this extension keeps in storage.local. Firefox has no `getBytesInUse` on the local area, so there
 * the size is counted the way Chrome counts it: each key plus its value as JSON.
 */
export async function localBytesInUse(excludeIcons = false): Promise<number> {
  const local = chrome.storage.local as { getBytesInUse?: (keys?: string | null) => Promise<number> };
  if (typeof local.getBytesInUse === 'function') {
    try {
      const total = await local.getBytesInUse();
      return excludeIcons ? Math.max(0, total - await local.getBytesInUse('siteIcons')) : total;
    } catch {
      // declared but not implemented: count it below
    }
  }
  const all = await chrome.storage.local.get(null);
  if (excludeIcons) delete all.siteIcons;
  return Object.entries(all).reduce((sum, [key, value]) => sum + new Blob([key + JSON.stringify(value)]).size, 0);
}
