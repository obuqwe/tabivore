/**
 * How a bookmark address is opened from the new tab page:
 * - web: an ordinary link works (http, https, ftp);
 * - browser: a link to a browser or local page (chrome:, file:, about:, ...) is blocked for a page of an
 *   extension, so it is opened through the tabs API;
 * - blocked: code in the address (javascript: bookmarklets, data:, vbscript:, blob:) is never opened from here.
 */
export type LinkKind = 'web' | 'browser' | 'blocked';

export function linkKind(url: string): LinkKind {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim())?.[1]?.toLowerCase();
  if (!scheme) return 'blocked';
  if (scheme === 'http' || scheme === 'https' || scheme === 'ftp') return 'web';
  if (scheme === 'javascript' || scheme === 'data' || scheme === 'vbscript' || scheme === 'blob' || scheme === 'filesystem') return 'blocked';
  return 'browser';
}

/** The part of a list to draw now, and how many are left after it. */
export function pageOf<T>(list: T[], shown: number): { items: T[]; rest: number } {
  return { items: list.slice(0, shown), rest: Math.max(0, list.length - shown) };
}
