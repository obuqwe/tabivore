/**
 * Site icons kept by the extension itself, for browsers without the `_favicon` page (Firefox). One small
 * picture per site, keyed by its domain. Free of chrome.* so it is unit-tested; site-icons.ts fills it.
 */
import { domainOf, isStashableUrl } from './shelf';

export interface IconEntry {
  /** A data: URL, so showing it never goes to the network. */
  icon: string;
  at: number;
}
export type IconCache = Record<string, IconEntry>;

/** Sites kept at most; the least recently refreshed are dropped first. */
export const ICON_LIMIT = 400;
/** An icon is fetched again only after this long. */
export const ICON_REFRESH_MS = 30 * 24 * 3_600_000;
/** A larger picture is not kept (it could not be shrunk): it would take storage for nothing. */
export const ICON_MAX_CHARS = 24_000;

/** The key an address's icon is kept under: the domain, without "www.". '' for addresses that have no site. */
export const iconKey = (url: string): string => (isStashableUrl(url) && !url.startsWith('file:') ? domainOf(url) : '');

/** Does this site need its icon (again)? */
export const needsIcon = (cache: IconCache, key: string, now: number): boolean =>
  !!key && (!cache[key] || now - cache[key]!.at > ICON_REFRESH_MS);

/** The cache with the new icons in it, trimmed to ICON_LIMIT; undefined when nothing changes. */
export function withIcons(cache: IconCache, found: [key: string, icon: string][], now: number): IconCache | undefined {
  const fresh = found.filter(([key, icon]) => key && icon.startsWith('data:image/') && icon.length <= ICON_MAX_CHARS);
  if (fresh.length === 0) return undefined;
  const next: IconCache = { ...cache };
  for (const [key, icon] of fresh) next[key] = { icon, at: now };
  const keys = Object.keys(next);
  if (keys.length > ICON_LIMIT) {
    keys
      .sort((a, b) => next[a]!.at - next[b]!.at)
      .slice(0, keys.length - ICON_LIMIT)
      .forEach((key) => delete next[key]);
  }
  return next;
}
