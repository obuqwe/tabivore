import { domainOf, type Site, type TopSite } from './shelf';

/**
 * What makes two permanent sites the same one: the domain (without "www."), the port and the path
 * (without a trailing slash) and the query. The fragment and the scheme do not count.
 */
export function siteKey(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, '');
    return `${domainOf(url)}${u.port ? `:${u.port}` : ''}${path}${u.search}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

/** The site of the list that is the same one as `url` (another id), if any. */
export const findDuplicate = (list: Site[], id: string, url: string): Site | undefined => {
  const key = siteKey(url);
  return list.find((s) => s.id !== id && siteKey(s.url) === key);
};

/** Add a site unless the list has it already; the same array when it is there (so a double click adds one tile). */
export function addSite(list: Site[], site: Site): Site[] {
  return list.some((s) => s.id === site.id) || findDuplicate(list, site.id, site.url) ? list : [...list, site];
}

/** The tile for a most-visited site: its origin, not the page the visit ended on (path, query, tokens). */
export function tileFromTopSite(top: TopSite, title: string, id: string): Site | undefined {
  try {
    const url = new URL(top.url);
    if (!/^https?:$/.test(url.protocol)) return undefined;
    return { id, title, url: `${url.origin}/` };
  } catch {
    return undefined;
  }
}

/** Add a tile unless the list has a site of that domain already (the suggestions work per domain). */
export function addSuggested(list: Site[], tile: Site): Site[] {
  const host = domainOf(tile.url);
  return list.some((s) => s.id === tile.id || domainOf(s.url) === host) ? list : [...list, tile];
}

/** Add a host to the dismissed ones once. */
export const dismissHost = (hosts: string[], host: string): string[] => (hosts.includes(host) ? hosts : [...hosts, host]);
