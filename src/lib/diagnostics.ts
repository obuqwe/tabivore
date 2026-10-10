/** The text a user attaches to a bug report: versions, settings, counts and recent errors, nothing personal. */
import type { ErrorEntry } from './error-log';
import type { GestureEntry } from './gesture-trace';
import { scrub } from './error-text';

export interface DiagnosticsInfo {
  version: string;
  userAgent: string;
  browserLanguage: string;
  /** Every setting except the list of excluded sites, which are the user's own addresses. */
  settings: Record<string, unknown>;
  excludedHostsCount: number;
  counts: { sites: number; stashedTabs: number; stashedGroups: number };
  storageBytes: number;
  historyPermission: boolean;
  errors: ErrorEntry[];
  /** The trail of the swipe's recent decisions. */
  gestures: GestureEntry[];
  now: number;
}

const two = (n: number) => String(n).padStart(2, '0');
const stamp = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}Z`;
};

export function buildReport(info: DiagnosticsInfo): string {
  const lines = [
    'Tabivore diagnostics',
    'Contains no web addresses, page titles, notes or quotes.',
    '',
    `Created: ${stamp(info.now)}`,
    `Version: ${info.version}`,
    `Browser: ${info.userAgent}`,
    `Browser language: ${info.browserLanguage}`,
    '',
    'Settings:',
    ...Object.entries(info.settings)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `  ${key}: ${JSON.stringify(value)}`),
    `  excludedHosts: ${info.excludedHostsCount} entries`,
    '',
    `Data: ${info.counts.sites} sites, ${info.counts.stashedTabs} stashed tabs, ${info.counts.stashedGroups} stashed groups, ${info.storageBytes} bytes stored`,
    `History permission: ${info.historyPermission ? 'granted' : 'not granted'}`,
    '',
    info.gestures.length === 0 ? 'Swipe decisions: none recorded' : `Swipe decisions (${info.gestures.length}, oldest first):`,
  ];
  for (const g of info.gestures) {
    lines.push(`- ${stamp(g.at)} ${g.event}${g.count > 1 ? ` x${g.count}` : ''}${g.detail ? ` (${g.detail})` : ''}`);
  }
  lines.push('', info.errors.length === 0 ? 'Errors: none recorded' : `Errors (${info.errors.length}, oldest first):`);
  for (const e of info.errors) {
    lines.push(`- ${stamp(e.at)} [${e.where}]${e.count > 1 ? ` x${e.count}` : ''} ${scrub(e.message)}`);
    if (e.stack) lines.push(...scrub(e.stack).split('\n').slice(0, 6).map((l) => `    ${l.trim()}`));
  }
  return lines.join('\n');
}
