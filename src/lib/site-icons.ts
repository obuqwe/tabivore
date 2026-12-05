/**
 * Filling the site icon cache (Firefox only: Chromium shows icons from its own cache through `_favicon`).
 * Icons come from the browser where it gives them as pictures (the most visited sites, some tabs), and
 * otherwise are fetched once from the site itself when one of its pages is put on the shelf.
 */
import { storage } from '@wxt-dev/storage';
import { ICON_MAX_CHARS, iconKey, needsIcon, withIcons, type IconCache } from './site-icons-core';
import { withLock } from './lock';
import { logError } from './error-log';
import { sitesItem, stashedGroupsItem, stashedTabsItem } from './shelf-storage';

export const siteIconsItem = storage.defineItem<IconCache>('local:siteIcons', { fallback: {} });

/** Icons are drawn at up to 36 px; twice that keeps them sharp on a Retina screen. */
const ICON_PX = 64;

const readAsDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** A small PNG of the picture, or the picture as it is when it cannot be redrawn (some SVG and ICO files). */
async function shrink(blob: Blob): Promise<string | undefined> {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, ICON_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await readAsDataUrl(await canvas.convertToBlob({ type: 'image/png' }));
  } catch {
    const raw = await readAsDataUrl(blob);
    return raw.length <= ICON_MAX_CHARS ? raw : undefined;
  }
}

/** The tab's icon as a data: URL. A web address is fetched without cookies, from the browser's cache when it has it. */
async function iconData(src: string): Promise<string | undefined> {
  const maxBytes = 512 * 1024;
  const data = src.startsWith('data:image/');
  if (data && src.length <= ICON_MAX_CHARS) return src;
  if (data && src.length > maxBytes * 2) return undefined;
  if (!data && !/^https?:\/\//i.test(src)) return undefined;
  const response = await fetch(src, { signal: AbortSignal.timeout(5000), credentials: 'omit', cache: 'force-cache', referrerPolicy: 'no-referrer' });
  if (!response.ok) return undefined;
  const reader = response.body?.getReader();
  if (!reader) return undefined;
  const chunks: BlobPart[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(new Uint8Array(value));
  }
  const blob = new Blob(chunks, { type: response.headers.get('content-type') ?? '' });
  if (!blob.type.startsWith('image/') && !/\.ico(\?|$)/i.test(src)) return undefined;
  return shrink(blob);
}

async function save(found: [string, string][]): Promise<void> {
  if (found.length === 0) return;
  await withLock(siteIconsItem.key, async () => {
    const next = withIcons(await siteIconsItem.getValue(), found, Date.now());
    if (next) await siteIconsItem.setValue(next);
  });
}

/** Keep the icons of these tabs' sites. Never throws: an icon is a nicety, the stash it follows has already worked. */
export async function rememberTabIcons(tabs: { url?: string; favIconUrl?: string; incognito?: boolean }[]): Promise<void> {
  if (!import.meta.env.FIREFOX) return;
  try {
    const cache = await siteIconsItem.getValue();
    const now = Date.now();
    const wanted = new Map<string, string>();
    for (const tab of tabs) {
      const key = iconKey(tab.url ?? '');
      if (!tab.incognito && tab.favIconUrl && needsIcon(cache, key, now) && !wanted.has(key)) wanted.set(key, tab.favIconUrl);
    }
    const found = await Promise.all(
      [...wanted].map(async ([key, src]): Promise<[string, string] | undefined> => {
        const icon = await iconData(src).catch(() => undefined);
        return icon ? [key, icon] : undefined;
      }),
    );
    await save(found.filter((entry): entry is [string, string] => !!entry));
  } catch (error) {
    void logError('site-icons', error);
  }
}

/** Keep the icons Firefox gives for the most visited sites (as pictures, no network). */
export async function rememberTopSiteIcons(): Promise<void> {
  if (!import.meta.env.FIREFOX) return;
  try {
    const get = chrome.topSites.get as unknown as (options: { includeFavicon: boolean; limit: number }) => Promise<{ url: string; favicon?: string }[]>;
    const sites = await get({ includeFavicon: true, limit: 50 });
    const cache = await siteIconsItem.getValue();
    const now = Date.now();
    // The pictures can be large: they are shrunk like the downloaded ones, or the cache would refuse them.
    const found = await Promise.all(
      sites.map(async (site): Promise<[string, string] | undefined> => {
        const key = iconKey(site.url);
        if (!site.favicon || !needsIcon(cache, key, now)) return undefined;
        const icon = await iconData(site.favicon).catch(() => undefined);
        return icon ? [key, icon] : undefined;
      }),
    );
    await save(found.filter((entry): entry is [string, string] => !!entry));
  } catch (error) {
    void logError('site-icons', error);
  }
}

/** Fill in icons for what is already saved (the shelf, favorite sites) from the tabs open on those sites now. */
export async function rememberSavedSiteIcons(): Promise<void> {
  if (!import.meta.env.FIREFOX) return;
  try {
    const [open, stashed, groups, sites] = await Promise.all([
      chrome.tabs.query({}),
      stashedTabsItem.getValue(),
      stashedGroupsItem.getValue(),
      sitesItem.getValue(),
    ]);
    const saved = new Set(
      [...stashed.map((tab) => tab.url), ...groups.flatMap((group) => group.tabs.map((tab) => tab.url)), ...sites.map((site) => site.url)].map(iconKey),
    );
    saved.delete('');
    await rememberTabIcons(open.filter((tab) => saved.has(iconKey(tab.url ?? ''))));
  } catch (error) {
    void logError('site-icons', error);
  }
}
