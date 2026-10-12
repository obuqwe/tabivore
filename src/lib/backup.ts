/** Export and import of everything the user keeps in the extension, as one JSON file. */

import {
  addAnnotation,
  ARCHIVE_AFTER_HOURS,
  cleanAnnotation,
  GROUP_TITLE_MAX,
  MAX_ANNOTATIONS,
  type Annotation,
  isGroupColor,
  isStashableUrl,
  newId,
  normalizeUrl,
  type Site,
  type StashedGroup,
  type StashedTab,
} from './shelf';
import { SHELF_DENSITIES } from './density';
import { cleanLayout } from './layout';
import { isThemePref } from './palettes';
import { THRESHOLD_MAX, THRESHOLD_MIN } from './limits';
import { LANGUAGES } from './t';

export const BACKUP_APP = 'tabivore';
/** What the files exported before the rename say; they are still accepted. */
const LEGACY_BACKUP_APP = 'arc-back';
export const BACKUP_VERSION = 2;

export interface BackupData {
  sites: Site[];
  stashedTabs: StashedTab[];
  stashedGroups: StashedGroup[];
  /** Hosts the user dismissed from the suggestions. */
  dismissedSuggestions: string[];
  settings: Record<string, unknown>;
}

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: number;
  data: BackupData;
}

export const buildBackup = (data: BackupData, now: number = Date.now()): Backup => ({
  app: BACKUP_APP,
  version: BACKUP_VERSION,
  exportedAt: now,
  data,
});

export const backupFileName = (now: Date = new Date()): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `tabivore-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
};

export type ParseResult =
  | { ok: true; data: BackupData }
  | { ok: false; reason: 'format' | 'version' | 'empty' };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** A file can be edited by hand or come from anywhere, so what an import keeps is bounded. */
export const IMPORT_LIMITS = {
  tabs: 20_000,
  groups: 5_000,
  sites: 5_000,
  linksPerGroup: 2_000,
  title: GROUP_TITLE_MAX,
  url: 2048,
  hosts: 500,
  dismissed: 5_000,
  /** How far ahead of now a saved date may be (clocks differ; a year 3000 would sit on top of the shelf forever). */
  futureMs: 86_400_000,
} as const;

/** Ids are used in drag data and selectors: a short plain string; anything else gets a fresh one. */
const SAFE_ID = /^[A-Za-z0-9_.:-]{1,64}$/;

/** The id from the file when it is safe and not yet used in the file; otherwise a new one. */
function takeId(value: unknown, used: Set<string>): string {
  let id = typeof value === 'string' && SAFE_ID.test(value) && !used.has(value) ? value : newId();
  while (used.has(id)) id = newId();
  used.add(id);
  return id;
}

const cut = (value: string, max: number): string => (value.length > max ? value.slice(0, max) : value);
const title = (value: unknown): string => cut(text(value).trim(), IMPORT_LIMITS.title);
const address = (value: unknown): string => cut(text(value).trim(), IMPORT_LIMITS.url);

/** A valid date not further ahead than a day; otherwise `now`. */
const time = (value: unknown, now: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= now + IMPORT_LIMITS.futureMs ? value : now;

/** Keep only well-formed entries: a file can be edited by hand or come from anywhere. One site per address. */
function cleanSites(raw: unknown): Site[] {
  const out: Site[] = [];
  const urls = new Set<string>();
  const ids = new Set<string>();
  for (const item of array(raw)) {
    if (out.length >= IMPORT_LIMITS.sites) break;
    if (!isRecord(item)) continue;
    const url = normalizeUrl(address(item.url));
    if (!url || urls.has(url)) continue;
    urls.add(url);
    out.push({ id: takeId(item.id, ids), url, title: title(item.title) || url });
  }
  return out;
}

/** Fold `extra` into `into`: annotations are added after its own, pinned if either is, manual if either is. */
function foldTab(into: StashedTab, extra: StashedTab): StashedTab {
  const own = into.annotations ?? [];
  const annotations = (extra.annotations ?? []).reduce(addAnnotation, own);
  const pinned = into.pinned || extra.pinned;
  const auto = into.source === 'auto' && extra.source === 'auto';
  if (annotations === own && !!pinned === !!into.pinned && (auto || into.source !== 'auto')) return into;
  const { annotations: _a, source: _s, pinned: _p, ...rest } = into;
  return {
    ...rest,
    ...(annotations.length ? { annotations } : {}),
    ...(auto ? { source: 'auto' as const } : {}),
    ...(pinned ? { pinned: true } : {}),
  };
}

function cleanTabs(raw: unknown, now: number): StashedTab[] {
  const out: StashedTab[] = [];
  const byUrl = new Map<string, number>();
  const ids = new Set<string>();
  for (const item of array(raw)) {
    if (!isRecord(item)) continue;
    const url = address(item.url);
    if (!isStashableUrl(url)) continue;
    // Version 1 files have one quote and one note per tab; later ones a list of pairs.
    const found = array(item.annotations).filter(isRecord).map(cleanAnnotation);
    const legacy = cleanAnnotation(item);
    const annotations = (found.length ? found : [legacy]).filter((a): a is Annotation => !!a).slice(-MAX_ANNOTATIONS);
    const same = byUrl.get(url);
    const entry: StashedTab = {
      id: '',
      url,
      title: title(item.title) || url,
      savedAt: time(item.savedAt, now),
      ...(annotations.length ? { annotations } : {}),
      ...(item.source === 'auto' ? { source: 'auto' as const } : {}),
      ...(item.pinned === true ? { pinned: true } : {}),
    };
    if (same !== undefined) {
      out[same] = foldTab(out[same]!, entry); // the shelf keeps one entry per address
      continue;
    }
    if (out.length >= IMPORT_LIMITS.tabs) continue;
    entry.id = takeId(item.id, ids);
    byUrl.set(url, out.length);
    out.push(entry);
  }
  return out;
}

function cleanGroups(raw: unknown, now: number): StashedGroup[] {
  const out: StashedGroup[] = [];
  const ids = new Set<string>();
  for (const item of array(raw)) {
    if (out.length >= IMPORT_LIMITS.groups) break;
    if (!isRecord(item)) continue;
    const tabs = array(item.tabs)
      .filter(isRecord)
      .map((tab) => ({ url: address(tab.url), title: title(tab.title) }))
      .filter((tab) => isStashableUrl(tab.url))
      .slice(0, IMPORT_LIMITS.linksPerGroup)
      .map((tab) => ({ url: tab.url, title: tab.title || tab.url }));
    if (tabs.length === 0) continue;
    const color = text(item.color);
    out.push({
      id: takeId(item.id, ids),
      title: title(item.title),
      color: isGroupColor(color) ? color : 'grey',
      tabs,
      savedAt: time(item.savedAt, now),
      ...(item.pinned === true ? { pinned: true } : {}),
    });
  }
  return out;
}

/** "https://www.Example.com:8080/x" -> "www.example.com"; undefined when it names no host. */
function hostOf(raw: string): string | undefined {
  const entry = raw.trim().toLowerCase();
  if (!entry) return undefined;
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(entry) ? entry : `http://${entry}`).hostname;
    return host || undefined;
  } catch {
    return undefined;
  }
}

/** The allowed value nearest to `value`. */
const nearest = (value: number, options: readonly number[]): number =>
  options.reduce((best, option) => (Math.abs(option - value) < Math.abs(best - value) ? option : best));

/** Only known settings of the right type survive; anything else falls back to the default. */
export function cleanSettings(raw: unknown, defaults: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(raw)) return {};
  const allowed: Record<string, readonly unknown[]> = {
    language: ['auto', ...LANGUAGES.map((l) => l.code)],
    timeFormat: ['auto', '24h', '12h'],
    shelfDensity: SHELF_DENSITIES,
  };
  const out: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = raw[key];
    if (key === 'layout') {
      if (value !== undefined) out.layout = cleanLayout(value);
      continue;
    }
    if (value === undefined || typeof value !== typeof fallback) continue;
    if (allowed[key] && !allowed[key].includes(value)) continue;
    if (key === 'theme' && !isThemePref(value)) continue; // auto, light, dark or a palette that exists
    if (typeof value === 'number' && !(Number.isFinite(value) && value > 0)) continue;
    if (Array.isArray(fallback)) continue; // lists are handled below
    if (key === 'threshold') out[key] = Math.min(Math.max(Math.round(value as number), THRESHOLD_MIN), THRESHOLD_MAX);
    else if (key === 'autoArchiveAfterHours') out[key] = nearest(value as number, ARCHIVE_AFTER_HOURS);
    else out[key] = value;
  }
  if (Array.isArray(raw.excludedHosts)) {
    const hosts = raw.excludedHosts.flatMap((h) => (typeof h === 'string' ? [hostOf(h)] : [])).filter((h): h is string => !!h);
    out.excludedHosts = [...new Set(hosts)].slice(0, IMPORT_LIMITS.hosts);
  }
  return out;
}

export function parseBackup(json: string, defaults: Record<string, unknown>, now: number = Date.now()): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'format' };
  }
  if (!isRecord(raw) || (raw.app !== BACKUP_APP && raw.app !== LEGACY_BACKUP_APP) || !isRecord(raw.data)) return { ok: false, reason: 'format' };
  if (typeof raw.version !== 'number' || raw.version > BACKUP_VERSION) return { ok: false, reason: 'version' };

  const data: BackupData = {
    sites: cleanSites(raw.data.sites),
    stashedTabs: cleanTabs(raw.data.stashedTabs, now),
    stashedGroups: cleanGroups(raw.data.stashedGroups, now),
    dismissedSuggestions: [
      ...new Set(
        array(raw.data.dismissedSuggestions)
          .filter((h): h is string => typeof h === 'string')
          .map((h) => cut(h.trim(), 253))
          .filter(Boolean),
      ),
    ].slice(0, IMPORT_LIMITS.dismissed),
    settings: cleanSettings(raw.data.settings, defaults),
  };
  const empty =
    data.sites.length + data.stashedTabs.length + data.stashedGroups.length === 0 &&
    Object.keys(data.settings).length === 0;
  return empty ? { ok: false, reason: 'empty' } : { ok: true, data };
}

export const countOf = (data: BackupData) => ({
  sites: data.sites.length,
  tabs: data.stashedTabs.length,
  groups: data.stashedGroups.length,
});

/** The id from a file entry, or a new one when `used` has it already (another entry of yours must not be shadowed). */
function freshId(id: string, used: Set<string>): string {
  let next = id;
  while (!next || used.has(next)) next = newId();
  used.add(next);
  return next;
}

const newestFirst = <T extends { savedAt: number }>(list: T[]): T[] => [...list].sort((a, b) => b.savedAt - a.savedAt);

/** Your sites, then the file's sites with an address you do not have yet. */
export function mergeSites(current: Site[], incoming: Site[]): Site[] {
  const urls = new Set(current.map((s) => s.url));
  const ids = new Set(current.map((s) => s.id));
  const added: Site[] = [];
  for (const site of incoming) {
    if (urls.has(site.url)) continue;
    urls.add(site.url);
    added.push({ ...site, id: freshId(site.id, ids) });
  }
  return added.length ? [...current, ...added] : current;
}

/**
 * Your tabs keep their order. A page you already have gains the file's annotations (and its pin); pages you do
 * not have go on top, newest first.
 */
export function mergeTabs(current: StashedTab[], incoming: StashedTab[]): StashedTab[] {
  const next = [...current];
  const byUrl = new Map(next.map((tab, i) => [tab.url, i] as const));
  const ids = new Set(next.map((tab) => tab.id));
  const added: StashedTab[] = [];
  const addedByUrl = new Map<string, number>();
  for (const tab of incoming) {
    const have = byUrl.get(tab.url);
    if (have !== undefined) {
      next[have] = foldTab(next[have]!, tab);
      continue;
    }
    const again = addedByUrl.get(tab.url);
    if (again !== undefined) {
      added[again] = foldTab(added[again]!, tab);
      continue;
    }
    addedByUrl.set(tab.url, added.length);
    added.push({ ...tab, id: freshId(tab.id, ids) });
  }
  const changed = added.length > 0 || next.some((tab, i) => tab !== current[i]);
  return changed ? [...newestFirst(added), ...next] : current;
}

/** The links of a group as a comparable key: groups holding the same links are the same group, whatever their ids. */
const linksKey = (group: StashedGroup): string => JSON.stringify([...new Set(group.tabs.map((tab) => tab.url))].sort());

/** Your groups keep their order; the file's groups you do not have (by links) go on top, newest first. */
export function mergeGroups(current: StashedGroup[], incoming: StashedGroup[]): StashedGroup[] {
  const keys = new Set(current.map(linksKey));
  const ids = new Set(current.map((g) => g.id));
  const added: StashedGroup[] = [];
  for (const group of incoming) {
    const key = linksKey(group);
    if (keys.has(key)) continue;
    keys.add(key);
    added.push({ ...group, id: freshId(group.id, ids) });
  }
  return added.length ? [...newestFirst(added), ...current] : current;
}

export const mergeDismissed = (current: string[], incoming: string[]): string[] => {
  const merged = [...new Set([...current, ...incoming])];
  return merged.length === current.length ? current : merged;
};

/**
 * What you have plus what the file brings. Nothing you have is removed or reordered, and the settings stay
 * yours: a file from another browser should not switch your language or turn the gesture off.
 */
export function mergeBackup(current: BackupData, incoming: BackupData): BackupData {
  return {
    sites: mergeSites(current.sites, incoming.sites),
    stashedTabs: mergeTabs(current.stashedTabs, incoming.stashedTabs),
    stashedGroups: mergeGroups(current.stashedGroups, incoming.stashedGroups),
    dismissedSuggestions: mergeDismissed(current.dismissedSuggestions, incoming.dismissedSuggestions),
    settings: current.settings,
  };
}
