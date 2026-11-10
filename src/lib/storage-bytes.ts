/**
 * Bytes this extension keeps in storage.local. Firefox has no `getBytesInUse` on the local area, so there
 * the size is counted the way Chrome counts it: each key plus its value as JSON.
 */
export async function localBytesInUse(): Promise<number> {
  const local = chrome.storage.local as { getBytesInUse?: () => Promise<number> };
  if (typeof local.getBytesInUse === 'function') {
    try {
      return await local.getBytesInUse();
    } catch {
      // declared but not implemented: count it below
    }
  }
  const all = await chrome.storage.local.get(null);
  return Object.entries(all).reduce((sum, [key, value]) => sum + new Blob([key + JSON.stringify(value)]).size, 0);
}
