/** Export and import of everything the user keeps in the extension, as one JSON file. */

import {
  cleanAnnotation,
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
import { isThemePref } from './palettes';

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
const time = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;

/** Keep only well-formed entries: a file can be edited by hand or come from anywhere. */
function cleanSites(raw: unknown): Site[] {
  const out: Site[] = [];
  for (const item of array(raw)) {
    if (!isRecord(item)) continue;
    const url = normalizeUrl(text(item.url));
    if (!url) continue;
    out.push({ id: text(item.id) || newId(), url, title: text(item.title).trim() || url });
  }
  return out;
}

function cleanTabs(raw: unknown, now: number): StashedTab[] {
  const out: StashedTab[] = [];
  for (const item of array(raw)) {
    if (!isRecord(item) || !isStashableUrl(text(item.url))) continue;
    const url = text(item.url);
    // Version 1 files have one quote and one note per tab; later ones a list of pairs.
    const found = array(item.annotations).filter(isRecord).map(cleanAnnotation);
    const legacy = cleanAnnotation(item);
    const annotations = (found.length ? found : [legacy]).filter((a): a is Annotation => !!a).slice(-MAX_ANNOTATIONS);
    out.push({
      id: text(item.id) || newId(),
      url,
      title: text(item.title) || url,
      savedAt: time(item.savedAt, now),
      ...(annotations.length ? { annotations } : {}),
      ...(item.source === 'auto' ? { source: 'auto' as const } : {}),
      ...(item.pinned === true ? { pinned: true } : {}),
    });
  }
  return out;
}

function cleanGroups(raw: unknown, now: number): StashedGroup[] {
  const out: StashedGroup[] = [];
  for (const item of array(raw)) {
    if (!isRecord(item)) continue;
    const tabs = array(item.tabs)
      .filter(isRecord)
      .filter((tab) => isStashableUrl(text(tab.url)))
      .map((tab) => ({ url: text(tab.url), title: text(tab.title) || text(tab.url) }));
    if (tabs.length === 0) continue;
    const color = text(item.color);
    out.push({
      id: text(item.id) || newId(),
      title: text(item.title),
      color: isGroupColor(color) ? color : 'grey',
      tabs,
      savedAt: time(item.savedAt, now),
      ...(item.pinned === true ? { pinned: true } : {}),
    });
  }
  return out;
}

/** Only known settings of the right type survive; anything else falls back to the default. */
export function cleanSettings(raw: unknown, defaults: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(raw)) return {};
  const allowed: Record<string, readonly unknown[]> = {
    language: ['auto', 'en', 'ru', 'es', 'fr', 'zh_CN', 'ja'],
    timeFormat: ['auto', '24h', '12h'],
    shelfDensity: SHELF_DENSITIES,
  };
  const out: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = raw[key];
    if (value === undefined || typeof value !== typeof fallback) continue;
    if (allowed[key] && !allowed[key].includes(value)) continue;
    if (key === 'theme' && !isThemePref(value)) continue; // auto, light, dark or a palette that exists
    if (typeof value === 'number' && !(Number.isFinite(value) && value > 0)) continue;
    if (Array.isArray(fallback)) continue; // lists are handled below
    out[key] = value;
  }
  if (Array.isArray(raw.excludedHosts)) {
    out.excludedHosts = raw.excludedHosts.filter((h): h is string => typeof h === 'string' && h.trim() !== '');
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
    dismissedSuggestions: array(raw.data.dismissedSuggestions).filter((h): h is string => typeof h === 'string'),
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

/** Add `extra` entries that are not in `base` yet (same id, or the same address, counts as there). */
function union<T extends { id: string }>(base: T[], extra: T[], same: (a: T, b: T) => boolean): T[] {
  const out = [...base];
  for (const item of extra) if (!out.some((have) => have.id === item.id || same(have, item))) out.push(item);
  return out;
}

/**
 * What you have plus what the file brings. Nothing you have is changed, and the settings stay yours:
 * a file from another browser should not switch your language or turn the gesture off.
 */
export function mergeBackup(current: BackupData, incoming: BackupData): BackupData {
  const byNewest = <T extends { savedAt: number }>(list: T[]) => [...list].sort((a, b) => b.savedAt - a.savedAt);
  return {
    sites: union(current.sites, incoming.sites, (a, b) => a.url === b.url),
    stashedTabs: byNewest(union(current.stashedTabs, incoming.stashedTabs, (a, b) => a.url === b.url)),
    stashedGroups: byNewest(union(current.stashedGroups, incoming.stashedGroups, () => false)),
    dismissedSuggestions: [...new Set([...current.dismissedSuggestions, ...incoming.dismissedSuggestions])],
    settings: current.settings,
  };
}
