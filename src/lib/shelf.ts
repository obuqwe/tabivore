/** Data model and pure helpers for the new tab page (sites, stashed tabs, stashed groups). */

import { NOTE_MAX, QUOTE_MAX } from './limits';
import { currentTimeFormat, t, tn, uiLanguage } from './t';

export interface Site {
  id: string;
  title: string;
  url: string;
}

/** One thing kept from a page: a quote with the note written to it, or a note on its own. */
export interface Annotation {
  /** Text selected on the page when it was stashed. */
  quote?: string;
  /** The user's own words: why this was saved. */
  note?: string;
}

export interface StashedTab {
  id: string;
  url: string;
  title: string;
  savedAt: number;
  /** What the user kept from this page, oldest first: text selected on it and/or their own words. */
  annotations?: Annotation[];
  /** Put on the shelf by auto-archive rather than by the user. */
  source?: 'auto';
  /** Kept above the others on the shelf. */
  pinned?: boolean;
}

export interface StashedGroupTab {
  url: string;
  title: string;
}

export interface StashedGroup {
  id: string;
  title: string;
  color: GroupColor;
  tabs: StashedGroupTab[];
  savedAt: number;
  /** Kept above the others on the shelf. */
  pinned?: boolean;
}

/** Colors of Chrome's tab groups, tuned to read on both light and dark pages. */
export const GROUP_COLORS = {
  grey: '#80868b',
  blue: '#4a8af4',
  red: '#e5534b',
  yellow: '#e8b100',
  green: '#34a853',
  pink: '#ec5f9e',
  purple: '#9b6bdf',
  cyan: '#1fb5c9',
  orange: '#f08c2e',
} as const;

export type GroupColor = keyof typeof GROUP_COLORS;

export function isGroupColor(color: string): color is GroupColor {
  return color in GROUP_COLORS;
}

export const colorOf = (color: string): string => (isGroupColor(color) ? GROUP_COLORS[color] : GROUP_COLORS.grey);

export const newId = (): string => crypto.randomUUID();

export const tabsCount = (n: number): string => tn('tabs', n);

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** "github.com" -> "https://github.com/"; undefined when the input is not a web address. */
export function normalizeUrl(input: string): string | undefined {
  const text = input.trim();
  if (!text) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    const webLike = /^https?:$/.test(url.protocol) && (url.hostname.includes('.') || url.hostname === 'localhost');
    return webLike ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Should the search box navigate to this text instead of searching for it? */
export function looksLikeUrl(input: string): boolean {
  const text = input.trim();
  if (!text || /\s/.test(text)) return false;
  return (
    /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ||
    /^localhost(:\d+)?(\/.*)?$/i.test(text) ||
    /^[^\s/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(text)
  );
}

/** Move the item at `from` so it ends up at index `to`. Returns a new list. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.min(Math.max(to, 0), next.length), 0, item as T);
  return next;
}

/** The most annotations kept per page; past it the oldest go. */
export const MAX_ANNOTATIONS = 50;

/** Trim and cap an annotation's texts; undefined when nothing is left of it. */
export function cleanAnnotation(raw: { quote?: unknown; note?: unknown }): Annotation | undefined {
  const quote = clip(typeof raw.quote === 'string' ? raw.quote : undefined, QUOTE_MAX);
  const note = clip(typeof raw.note === 'string' ? raw.note : undefined, NOTE_MAX);
  return quote || note ? { ...(quote ? { quote } : {}), ...(note ? { note } : {}) } : undefined;
}

/**
 * Add one annotation after the ones a page already has. The same quote again is not kept twice:
 * it only gains the note if it had none. The same note on its own, again, is likewise ignored.
 */
export function addAnnotation(list: Annotation[] = [], added: Annotation): Annotation[] {
  const same = list.findIndex((a) => (added.quote ? a.quote === added.quote : !a.quote && a.note === added.note));
  if (same >= 0) {
    const old = list[same]!;
    if (!added.note || old.note === added.note) return list;
    if (!old.note) return list.map((a, i) => (i === same ? { ...a, note: added.note } : a));
  }
  return [...list, added].slice(-MAX_ANNOTATIONS);
}

/**
 * Newest first; stashing a URL that is already on the shelf moves it to the top.
 * What it already had is kept, and new annotations are added after it.
 */
export function addStashedTab(list: StashedTab[], tab: StashedTab): StashedTab[] {
  const previous = list.find((t) => t.url === tab.url);
  const annotations = (tab.annotations ?? []).reduce(addAnnotation, previous?.annotations ?? []);
  const { annotations: _own, ...rest } = tab;
  const pinned = tab.pinned || previous?.pinned;
  const merged: StashedTab = { ...rest, ...(annotations.length ? { annotations } : {}), ...(pinned ? { pinned: true } : {}) };
  return [merged, ...list.filter((t) => t.url !== tab.url)];
}

/** Set (or, empty, remove) the note of one annotation; an annotation left with nothing is dropped. */
export function setAnnotationNote(tab: StashedTab, index: number, note: string | undefined): StashedTab {
  const kept = clip(note, NOTE_MAX);
  const annotations = (tab.annotations ?? []).flatMap((a, i) => {
    if (i !== index) return [a];
    const { note: _old, ...rest } = a;
    const next: Annotation = kept ? { ...rest, note: kept } : rest;
    return next.quote || next.note ? [next] : [];
  });
  const { annotations: _gone, ...rest } = tab;
  return annotations.length ? { ...rest, annotations } : rest;
}

/** Add a note that goes with no quote. */
export function addNote(tab: StashedTab, note: string | undefined): StashedTab {
  const kept = clip(note, NOTE_MAX);
  return kept ? { ...tab, annotations: [...(tab.annotations ?? []), { note: kept }].slice(-MAX_ANNOTATIONS) } : tab;
}

/** Drop one annotation. */
export function removeAnnotation(tab: StashedTab, index: number): StashedTab {
  const annotations = (tab.annotations ?? []).filter((_, i) => i !== index);
  const { annotations: _gone, ...rest } = tab;
  return annotations.length ? { ...rest, annotations } : rest;
}

/** Trim and cap user text; empty becomes undefined so it is not stored at all. */
export function clip(text: string | undefined, max: number): string | undefined {
  const clean = text?.trim();
  if (!clean) return undefined;
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export { NOTE_MAX, QUOTE_MAX };

/** Replace the group with the same id in place, or put a new one on top. */
export function saveGroup(list: StashedGroup[], group: StashedGroup): StashedGroup[] {
  const index = list.findIndex((g) => g.id === group.id);
  if (index < 0) return [group, ...list];
  const next = [...list];
  next[index] = group;
  return next;
}

/** Is the address already used by a stashed tab other than this one? (the shelf keeps one entry per address) */
export const urlTaken = (list: StashedTab[], id: string, url: string): boolean => list.some((t) => t.id !== id && t.url === url);

/** Change the address and name of one stashed tab; its annotations and date stay. */
export const editStashedTab = (list: StashedTab[], id: string, link: StashedGroupTab): StashedTab[] =>
  list.map((t) => (t.id === id ? { ...t, ...link } : t));

/** Change the address and name of one tab of a group (tabs have no ids, so by position). */
export function editGroupTab(group: StashedGroup, index: number, link: StashedGroupTab): StashedGroup {
  if (index < 0 || index >= group.tabs.length) return group;
  return { ...group, tabs: group.tabs.map((tab, i) => (i === index ? link : tab)) };
}

export const removeById = <T extends { id: string }>(list: T[], id: string): T[] => list.filter((item) => item.id !== id);

/** First letter or digit of the title (or the domain), uppercased: the favicon fallback. */
export function letterOf(title: string, url: string): string {
  const match = (title || domainOf(url)).match(/[\p{L}\p{N}]/u);
  return (match?.[0] ?? '?').toUpperCase();
}

/** Stable palette slot for a string, so a site keeps its fallback color. */
export function hueIndex(text: string, slots = 8): number {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash % slots;
}

interface TreeNode {
  url?: string;
  children?: TreeNode[];
}

/** Number of bookmarks (not folders) under a node. */
export function countBookmarks(node: TreeNode): number {
  if (node.url) return 1;
  return (node.children ?? []).reduce((sum, child) => sum + countBookmarks(child), 0);
}

/** Tabs that can be saved by URL; chrome://, extension and blank pages cannot. */
export const isStashableUrl = (url: string | undefined): url is string => !!url && /^(https?|file|ftp):/i.test(url);

export interface TopSite {
  url: string;
  title: string;
}

export interface Suggestion extends TopSite {
  /** Domain without "www.", used to tell sites apart. */
  host: string;
}

const NAME_MAX = 24;
const NAME_SEPARATORS = /\s[|\-–—·•]\s|:\s/;
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac']);

const squash = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The part of a host that names the site: "github" for gist.github.com, "bbc" for bbc.co.uk. */
function brandLabel(host: string): string {
  const labels = host.split('.');
  if (labels.length === 1) return labels[0]!;
  const last = labels.at(-1)!;
  const prev = labels.at(-2)!;
  return labels.length >= 3 && last.length === 2 && SECOND_LEVEL.has(prev) ? labels.at(-3)! : prev;
}

function isSiteRoot(url: string): boolean {
  try {
    const { pathname, search } = new URL(url);
    return pathname === '/' && !search;
  } catch {
    return false;
  }
}

/**
 * Tile name taken from a page title. Titles mix the site name with the page and a tagline
 * ("Inbox (3) - me@mail.com - Gmail", "GitHub: Let's build from here"), so the part that looks
 * like the site's name wins: one that matches the domain, else the first part on a site's front
 * page and the last part on an inner page. With nothing short enough, the domain is the name.
 */
export function shortTitle(title: string, url: string): string {
  const host = domainOf(url);
  const fits = title
    .split(NAME_SEPARATORS)
    .map((part) => part.trim())
    .filter((part) => part && part.length <= NAME_MAX);
  if (fits.length === 0) return host;

  const brand = squash(brandLabel(host));
  const named =
    brand.length >= 3
      ? fits.find((part) => {
          const name = squash(part);
          return name.length >= 3 && (name.includes(brand) || brand.includes(name));
        })
      : undefined;
  if (named) return named;
  return (isSiteRoot(url) || fits.length === 1 ? fits[0] : fits.at(-1))!;
}

/** Frequently visited web sites that are not yet permanent sites and were not dismissed. */
export function suggestSites(top: TopSite[], sites: Site[], dismissedHosts: string[], limit = 8): Suggestion[] {
  const skip = new Set([...sites.map((s) => domainOf(s.url)), ...dismissedHosts]);
  const out: Suggestion[] = [];
  for (const site of top) {
    if (!/^https?:/i.test(site.url)) continue;
    const host = domainOf(site.url);
    if (skip.has(host)) continue;
    skip.add(host); // one suggestion per site
    out.push({ ...site, host });
    if (out.length === limit) break;
  }
  return out;
}

/** Readable name for a stashed link: its text when there is one, else "domain/path". */
export function linkTitle(text: string | undefined, url: string): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (clean) return clean.length > 120 ? `${clean.slice(0, 117)}…` : clean;
  try {
    const { pathname, search } = new URL(url);
    return domainOf(url) + (pathname === '/' && !search ? '' : pathname + search);
  } catch {
    return url;
  }
}

/** The time of day as the user wants it: 14:05 or 2:05 PM (or whatever the language writes) when left on auto. */
export function formatTime(date: Date): string {
  const lang = uiLanguage();
  const pref = currentTimeFormat();
  // Without a choice the language decides: 24-hour ones write "09:05", 12-hour ones "9:05 AM".
  const hour12 = pref === 'auto' ? new Intl.DateTimeFormat(lang, { hour: 'numeric' }).resolvedOptions().hour12 : pref === '12h';
  return date.toLocaleTimeString(lang, {
    hour: hour12 ? 'numeric' : '2-digit',
    minute: '2-digit',
    ...(pref === 'auto' ? {} : { hourCycle: hour12 ? 'h12' : 'h23' }), // h23: midnight is 00:10, never 24:10
  });
}

/** The complete date and time, for a tooltip. */
export function formatFullDate(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.toLocaleDateString(uiLanguage(), { dateStyle: 'medium' })}, ${formatTime(date)}`;
}

/** "today, 14:05", "yesterday, 09:30", "Oct 4" or "Oct 4, 2025" in the chosen language: when something was stashed. */
export function formatSavedAt(timestamp: number, now: number = Date.now()): string {
  const lang = uiLanguage();
  const date = new Date(timestamp);
  const today = new Date(now);
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((dayStart(today) - dayStart(date)) / 86_400_000);

  if (days === 0 || days === 1) {
    const time = formatTime(date);
    const word = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-days, 'day');
    return `${word}${/^(zh|ja)/.test(lang) ? ' ' : ', '}${time}`;
  }
  const withYear = date.getFullYear() !== today.getFullYear();
  return date
    .toLocaleDateString(lang, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) })
    .replace(/\.(?=\s|$)/g, '')
    .replace(/\s*г$/, '');
}

export const quotaMessage = (): string => t('err.quota');
export const genericErrorMessage = (): string => t('err.generic');

/** Chrome rejects writes past the storage quota with a "... quota exceeded" error. */
export function isQuotaError(error: unknown): boolean {
  return /quota/i.test(error instanceof Error ? error.message : String(error));
}

/** A short, user-facing reason for a failed save. */
export const describeSaveError = (error: unknown): string => (isQuotaError(error) ? quotaMessage() : genericErrorMessage());

/** "340 KB", "1.2 MB" (or "Ko", "Mo", "КБ"…) in the browser's language. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return t('bytes.b', bytes);
  if (bytes < 1024 * 1024) return t('bytes.kb', Math.round(bytes / 1024));
  return t('bytes.mb', (bytes / (1024 * 1024)).toLocaleString(uiLanguage(), { maximumFractionDigits: 1 }));
}

interface OpenTabLike {
  id?: number;
  url?: string;
  lastAccessed?: number;
}

/** The most recently used open tab of the same site as `url` (www. ignored), except `excludeId`. */
export function pickOpenTab<T extends OpenTabLike>(tabs: T[], url: string, excludeId?: number): T | undefined {
  const host = domainOf(url);
  return tabs
    .filter((t) => t.id !== undefined && t.id !== excludeId && /^https?:/i.test(t.url ?? '') && domainOf(t.url!) === host)
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}

/** Query parameters that only say where a visitor came from, so they do not make a page another page. */
const TRACKING_PARAM = /^(utm_.+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|yclid|twclid|ttclid|li_fat_id|mc_cid|mc_eid|igshid|_ga|_gl|si)$/i;

/** The query without tracking parameters, in a fixed order ("?b=2&a=1" and "?a=1&b=2" are the same). */
function meaningfulQuery(url: URL): string {
  const pairs = [...url.searchParams].filter(([key]) => !TRACKING_PARAM.test(key));
  return pairs
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('&');
}

/** The #/route or #!/route of a hash-routed app; any other fragment is just a place on the page. */
const routeOf = (url: URL): string => (/^#!?\//.test(url.hash) ? url.hash : '');

/**
 * The same page, not just the same site: scheme, "www.", a plain #fragment (not a #/route) and tracking parameters
 * (utm_*, fbclid…) do not matter; the path and the other query parameters do.
 */
export function isSamePage(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    const path = (u: URL) => u.pathname.replace(/\/+$/, '') || '/';
    return (
      /^https?:$/.test(x.protocol) &&
      /^https?:$/.test(y.protocol) &&
      domainOf(a) === domainOf(b) &&
      x.port === y.port &&
      path(x) === path(y) &&
      meaningfulQuery(x) === meaningfulQuery(y) &&
      routeOf(x) === routeOf(y)
    );
  } catch {
    return false;
  }
}

/** The most recently used open tab showing exactly the page at `url` (see isSamePage), except `excludeId`. */
export function pickTabOnPage<T extends OpenTabLike>(tabs: T[], url: string, excludeId?: number): T | undefined {
  return tabs
    .filter((t) => t.id !== undefined && t.id !== excludeId && !!t.url && isSamePage(t.url, url))
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}

/** The groups that hold a tab showing the same page as `url` (see isSamePage). */
export const groupsWithPage = (groups: StashedGroup[], url: string): StashedGroup[] =>
  groups.filter((g) => g.tabs.some((tab) => isSamePage(tab.url, url)));

/** The address without its tracking parameters, so a page found with or without them is the same entry. */
function withoutTracking(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) if (TRACKING_PARAM.test(key)) parsed.searchParams.delete(key);
    return parsed.href;
  } catch {
    return url;
  }
}

/** Case-insensitive search: every whitespace-separated term must occur in at least one of the texts. A blank query matches all. */
export function matchesQuery(haystack: string[], query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const texts = haystack.map((text) => text.toLowerCase());
  return terms.every((term) => texts.some((text) => text.includes(term)));
}

/** A stashed tab matches by its title, address and every quote and note kept from it. */
export const tabMatches = (tab: StashedTab, query: string): boolean =>
  matchesQuery(
    [tab.title, tab.url, ...(tab.annotations ?? []).flatMap((a) => [a.quote ?? '', a.note ?? ''])],
    query,
  );

/**
 * The tabs of a group that a query finds, in their original order. A tab is found by its own title and
 * address (with and without tracking parameters) or by the group's title, so a query naming the group
 * keeps every tab. A blank query finds all tabs.
 */
export function visibleGroupTabs(group: StashedGroup, query: string): StashedGroupTab[] {
  if (!query.trim()) return group.tabs;
  return group.tabs.filter((tab) => matchesQuery([group.title, tab.title, tab.url, withoutTracking(tab.url)], query));
}

/** A group matches when at least one of its tabs is found (see visibleGroupTabs); a blank query matches every group. */
export const groupMatches = (group: StashedGroup, query: string): boolean =>
  !query.trim() || visibleGroupTabs(group, query).length > 0;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Split a text into parts for highlighting: every occurrence of a whitespace-separated query term
 * (case-insensitive, taken literally) is a match; overlapping or adjacent ones are merged.
 * A blank query, or no match, gives the whole text as one non-matching part.
 */
export function highlightParts(text: string, query: string): Array<{ text: string; match: boolean }> {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (!text || terms.length === 0) return [{ text, match: false }];

  const ranges: Array<[number, number]> = [];
  for (const term of terms) {
    for (const found of text.matchAll(new RegExp(escapeRegExp(term), 'gi'))) {
      ranges.push([found.index, found.index + found[0].length]);
    }
  }
  if (ranges.length === 0) return [{ text, match: false }];

  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }

  const parts: Array<{ text: string; match: boolean }> = [];
  let position = 0;
  for (const [start, end] of merged) {
    if (start > position) parts.push({ text: text.slice(position, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    position = end;
  }
  if (position < text.length) parts.push({ text: text.slice(position), match: false });
  return parts;
}

interface IdleTabLike {
  id?: number;
  url?: string;
  active: boolean;
  pinned: boolean;
  audible?: boolean;
  groupId: number;
  lastAccessed?: number;
}

/** chrome.tabGroups.TAB_GROUP_ID_NONE, without touching chrome.* here. */
const NO_GROUP = -1;

/**
 * Tabs auto-archive may put away: not looked at for `idleMs`, and not active, pinned,
 * grouped, playing sound or a page that cannot be stashed.
 */
export function pickIdleTabs<T extends IdleTabLike>(tabs: T[], now: number, idleMs: number): T[] {
  return tabs.filter(
    (t) =>
      t.id !== undefined &&
      !t.active &&
      !t.pinned &&
      !t.audible &&
      t.groupId === NO_GROUP &&
      isStashableUrl(t.url) &&
      t.lastAccessed !== undefined &&
      now - t.lastAccessed >= idleMs,
  );
}

/** The choices for "archive after", labelled in the browser's language. */
export const archiveAfterOptions = (): { hours: number; label: string }[] => [
  ...[1, 3, 6, 12].map((hours) => ({ hours, label: tn('hours', hours) })),
  ...[1, 3, 7].map((days) => ({ hours: days * 24, label: tn('days', days) })),
];

export interface HistoryLike {
  url?: string;
  title?: string;
  visitCount?: number;
  typedCount?: number;
}

export interface HistorySuggestion {
  host: string;
  /** The site's address: the origin of its most visited page. */
  url: string;
  title: string;
}

/**
 * Sites to offer while an address is typed: history pages grouped by site, the most
 * visited first, without the sites that are already permanent.
 */
export function suggestFromHistory(items: HistoryLike[], sites: Site[], limit = 6): HistorySuggestion[] {
  const skip = new Set(sites.map((s) => domainOf(s.url)));
  const score = (item: HistoryLike) => (item.visitCount ?? 0) + 2 * (item.typedCount ?? 0);
  const byHost = new Map<string, { total: number; best: HistoryLike; bestScore: number }>();

  for (const item of items) {
    if (!item.url || !/^https?:/i.test(item.url)) continue;
    const host = domainOf(item.url);
    if (skip.has(host)) continue;
    const entry = byHost.get(host) ?? { total: 0, best: item, bestScore: -1 };
    entry.total += score(item);
    if (score(item) > entry.bestScore) {
      entry.best = item;
      entry.bestScore = score(item);
    }
    byHost.set(host, entry);
  }

  return [...byHost.entries()]
    .sort(([hostA, a], [hostB, b]) => b.total - a.total || hostA.localeCompare(hostB))
    .slice(0, limit)
    .map(([host, { best }]) => ({
      host,
      url: `${new URL(best.url!).origin}/`,
      title: shortTitle(best.title ?? '', best.url!),
    }));
}

/** Moves the item `fromId` to the position the item `toId` has now (as moveItem does); the same array when either id is unknown or they are equal. */
export function moveBefore<T extends { id: string }>(list: T[], fromId: string, toId: string): T[] {
  if (fromId === toId) return list;
  const from = list.findIndex((item) => item.id === fromId);
  const to = list.findIndex((item) => item.id === toId);
  if (from === -1 || to === -1) return list;
  return moveItem(list, from, to);
}

/** The list with pinned items first; the order inside both parts is kept (a new list, the items are the same). */
export function pinnedFirst<T extends { pinned?: boolean }>(list: T[]): T[] {
  return [...list.filter((item) => item.pinned), ...list.filter((item) => !item.pinned)];
}

/** Pin or unpin one item (the stored order stays; pinnedFirst puts it up). The same list when nothing changes. */
export function setPinned<T extends { id: string; pinned?: boolean }>(list: T[], id: string, pinned: boolean): T[] {
  if (!list.some((item) => item.id === id && !!item.pinned !== pinned)) return list;
  return list.map((item) => {
    if (item.id !== id) return item;
    const { pinned: _old, ...rest } = item;
    return (pinned ? { ...rest, pinned: true } : rest) as T;
  });
}

/**
 * Move `fromId` to the place of `toId` in the displayed order (pinned first). An item stays in its
 * own part: a pinned one cannot go below the pinned ones, nor an unpinned one above them.
 * The same list when nothing moves.
 */
export function moveBeforeInPart<T extends { id: string; pinned?: boolean }>(list: T[], fromId: string, toId: string): T[] {
  const shown = pinnedFirst(list);
  const from = shown.find((item) => item.id === fromId);
  const to = shown.find((item) => item.id === toId);
  if (!from || !to || from === to || !from.pinned !== !to.pinned) return list;
  return moveBefore(shown, fromId, toId);
}

/** One place up (-1) or down (+1) in the displayed order, inside the item's own part (see moveBeforeInPart). */
export function stepInPart<T extends { id: string; pinned?: boolean }>(list: T[], id: string, delta: -1 | 1): T[] {
  const shown = pinnedFirst(list);
  const at = shown.findIndex((item) => item.id === id);
  const next = shown[at + delta];
  if (at === -1 || !next || !shown[at]!.pinned !== !next.pinned) return list;
  return moveItem(shown, at, at + delta);
}

/** An item taken off a list, with the place it had. */
export interface Removed<T> {
  item: T;
  index: number;
}

/** The list without the items whose ids are given, and what was taken (in list order, with the old places). */
export function removeMany<T extends { id: string }>(list: T[], ids: Iterable<string>): { list: T[]; removed: Removed<T>[] } {
  const set = new Set(ids);
  const removed: Removed<T>[] = [];
  list.forEach((item, index) => {
    if (set.has(item.id)) removed.push({ item, index });
  });
  return removed.length ? { list: list.filter((item) => !set.has(item.id)), removed } : { list, removed };
}

/**
 * Put removed items back at their old places (as far as the list still reaches). Skipped are the ones
 * whose id is on the list again and those `taken` says are there under another id.
 */
export function restoreRemoved<T extends { id: string }>(list: T[], removed: Removed<T>[], taken: (list: T[], item: T) => boolean = () => false): T[] {
  const next = [...list];
  for (const { item, index } of [...removed].sort((a, b) => a.index - b.index)) {
    if (next.some((have) => have.id === item.id) || taken(next, item)) continue;
    next.splice(Math.min(index, next.length), 0, item);
  }
  return next;
}

/** Is a tab with this address on the list under another id? For restoreRemoved: the shelf keeps one entry per address. */
export const tabAddressTaken = (list: StashedTab[], item: StashedTab): boolean => urlTaken(list, item.id, item.url);

/** Put an annotation back at its old place on the tab. */
export function insertAnnotation(tab: StashedTab, index: number, annotation: Annotation): StashedTab {
  const list = [...(tab.annotations ?? [])];
  list.splice(Math.min(Math.max(index, 0), list.length), 0, annotation);
  return { ...tab, annotations: list.slice(-MAX_ANNOTATIONS) };
}

/** Remove one link of a group by position; a group left empty stays (the caller decides). */
export function removeGroupTab(group: StashedGroup, index: number): StashedGroup {
  if (index < 0 || index >= group.tabs.length) return group;
  return { ...group, tabs: group.tabs.filter((_, i) => i !== index) };
}

export type MoveToGroup =
  | { status: 'added'; tabs: StashedTab[]; groups: StashedGroup[]; removed: Removed<StashedTab>; at: number }
  | { status: 'duplicate' | 'missing' };

/**
 * Take a separate tab off the shelf and add its link to the end of a group. When the group already has
 * the same page (see isSamePage) nothing changes and the tab stays where it is.
 */
export function moveTabToGroup(tabs: StashedTab[], groups: StashedGroup[], tabId: string, groupId: string): MoveToGroup {
  const index = tabs.findIndex((tab) => tab.id === tabId);
  const group = groups.find((g) => g.id === groupId);
  if (index === -1 || !group) return { status: 'missing' };
  const tab = tabs[index]!;
  if (group.tabs.some((have) => have.url === tab.url || isSamePage(have.url, tab.url))) return { status: 'duplicate' };
  return {
    status: 'added',
    tabs: tabs.filter((x) => x.id !== tabId),
    groups: groups.map((g) => (g.id === groupId ? { ...g, tabs: [...g.tabs, { url: tab.url, title: tab.title }] } : g)),
    removed: { item: tab, index },
    at: group.tabs.length,
  };
}

/** Undo moveTabToGroup: the link leaves the group (found at `at`, else by address) and the tab returns to its place. */
export function undoMoveToGroup(
  tabs: StashedTab[],
  groups: StashedGroup[],
  groupId: string,
  removed: Removed<StashedTab>,
  at: number,
): { tabs: StashedTab[]; groups: StashedGroup[] } {
  const url = removed.item.url;
  return {
    tabs: restoreRemoved(tabs, [removed], tabAddressTaken),
    groups: groups.map((g) => {
      if (g.id !== groupId) return g;
      const index = g.tabs[at]?.url === url ? at : g.tabs.map((x) => x.url).lastIndexOf(url);
      return removeGroupTab(g, index);
    }),
  };
}

export type MoveOutOfGroup =
  | {
      status: 'moved';
      tabs: StashedTab[];
      groups: StashedGroup[];
      /** The separate tab made from the link; none when the shelf already had that address. */
      created?: StashedTab;
      link: StashedGroupTab;
      at: number;
      /** The group, when the link was its last one: it is removed with it, and put back by the undo. */
      removedGroup?: Removed<StashedGroup>;
    }
  | { status: 'missing' };

/**
 * Take one link out of a group and make it a separate stashed tab (the newest one). When the shelf already
 * has a tab with that address the link just leaves the group. A group left without links is removed.
 */
export function moveTabOutOfGroup(
  tabs: StashedTab[],
  groups: StashedGroup[],
  groupId: string,
  at: number,
  newTabId: string,
  now: number = Date.now(),
): MoveOutOfGroup {
  const groupIndex = groups.findIndex((g) => g.id === groupId);
  const group = groups[groupIndex];
  const link = group?.tabs[at];
  if (!group || !link) return { status: 'missing' };

  const taken = tabs.some((tab) => tab.url === link.url);
  const created: StashedTab | undefined = taken ? undefined : { id: newTabId, url: link.url, title: link.title || link.url, savedAt: now };
  const last = group.tabs.length === 1;
  return {
    status: 'moved',
    tabs: created ? [created, ...tabs] : tabs,
    groups: last ? groups.filter((g) => g.id !== groupId) : groups.map((g) => (g.id === groupId ? removeGroupTab(g, at) : g)),
    ...(created ? { created } : {}),
    link,
    at,
    ...(last ? { removedGroup: { item: group, index: groupIndex } } : {}),
  };
}

/** Undo moveTabOutOfGroup: the link goes back to its place in the group (or the removed group returns), the new tab goes. */
export function undoMoveOutOfGroup(
  tabs: StashedTab[],
  groups: StashedGroup[],
  groupId: string,
  moved: Extract<MoveOutOfGroup, { status: 'moved' }>,
): { tabs: StashedTab[]; groups: StashedGroup[] } {
  const nextTabs = moved.created ? removeById(tabs, moved.created.id) : tabs;
  if (moved.removedGroup) return { tabs: nextTabs, groups: restoreRemoved(groups, [moved.removedGroup]) };
  return {
    tabs: nextTabs,
    groups: groups.map((g) => {
      if (g.id !== groupId) return g;
      const list = [...g.tabs];
      list.splice(Math.min(moved.at, list.length), 0, moved.link);
      return { ...g, tabs: list };
    }),
  };
}

export type MoveBetweenGroups =
  | {
      status: 'moved';
      groups: StashedGroup[];
      link: StashedGroupTab;
      /** Where the link was in the source group, and where it is now at the end of the target. */
      fromAt: number;
      toAt: number;
      /** The source group, when the link was its last one: it is removed with it, and put back by the undo. */
      removedGroup?: Removed<StashedGroup>;
    }
  | { status: 'duplicate' | 'missing' | 'same' };

/**
 * Move one link of a group to the end of another group. When the target already has the same page (see
 * isSamePage) nothing changes. A source group left without links is removed.
 */
export function moveLinkBetweenGroups(groups: StashedGroup[], fromId: string, at: number, toId: string): MoveBetweenGroups {
  if (fromId === toId) return { status: 'same' };
  const fromIndex = groups.findIndex((g) => g.id === fromId);
  const from = groups[fromIndex];
  const to = groups.find((g) => g.id === toId);
  const link = from?.tabs[at];
  if (!from || !to || !link) return { status: 'missing' };
  if (to.tabs.some((have) => have.url === link.url || isSamePage(have.url, link.url))) return { status: 'duplicate' };

  const last = from.tabs.length === 1;
  const next = groups
    .map((g) => {
      if (g.id === toId) return { ...g, tabs: [...g.tabs, link] };
      if (g.id === fromId) return removeGroupTab(g, at);
      return g;
    })
    .filter((g) => !(last && g.id === fromId));
  return {
    status: 'moved',
    groups: next,
    link,
    fromAt: at,
    toAt: to.tabs.length,
    ...(last ? { removedGroup: { item: from, index: fromIndex } } : {}),
  };
}

/** Undo moveLinkBetweenGroups: the link leaves the target and goes back to its place in the source group. */
export function undoMoveBetweenGroups(
  groups: StashedGroup[],
  fromId: string,
  toId: string,
  moved: Extract<MoveBetweenGroups, { status: 'moved' }>,
): StashedGroup[] {
  const url = moved.link.url;
  const without = groups.map((g) => {
    if (g.id !== toId) return g;
    const index = g.tabs[moved.toAt]?.url === url ? moved.toAt : g.tabs.map((x) => x.url).lastIndexOf(url);
    return removeGroupTab(g, index);
  });
  if (moved.removedGroup) return restoreRemoved(without, [moved.removedGroup]);
  return without.map((g) => {
    if (g.id !== fromId) return g;
    const list = [...g.tabs];
    list.splice(Math.min(moved.fromAt, list.length), 0, moved.link);
    return { ...g, tabs: list };
  });
}

/** Ids of the tabs that auto-archive put on the shelf and the user did not pin. */
export const autoArchivedIds = (tabs: StashedTab[]): string[] => tabs.filter((tab) => tab.source === 'auto' && !tab.pinned).map((tab) => tab.id);
