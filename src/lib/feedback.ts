import { buildReport } from './diagnostics';
import { errorLogItem } from './error-log';
import { gestureLogItem } from './gesture-log';
import { sitesItem, stashedGroupsItem, stashedTabsItem } from './shelf-storage';
import { loadSettings } from './storage';
import { localBytesInUse } from './storage-bytes';

/**
 * Where bug reports go: a page on the developer's site that explains how to send the copied report.
 * Nothing is sent by the extension itself: the page is opened in a tab and the report is on the clipboard.
 * Keeping the destination behind a page lets it change (for example to an issue tracker) without a new release.
 * Empty hides the button.
 */
export const FEEDBACK_URL = 'https://obukhov.dev/tabivore/feedback/';

/** Collect the report from what is stored right now. */
export async function collectReport(): Promise<string> {
  const [settings, sites, tabs, groups, errors, gestures, storageBytes, historyPermission] = await Promise.all([
    loadSettings(),
    sitesItem.getValue(),
    stashedTabsItem.getValue(),
    stashedGroupsItem.getValue(),
    errorLogItem.getValue(),
    gestureLogItem.getValue(),
    localBytesInUse(),
    chrome.permissions.contains({ permissions: ['history'] }),
  ]);
  const { excludedHosts, ...rest } = settings;
  return buildReport({
    version: chrome.runtime.getManifest().version,
    userAgent: navigator.userAgent,
    browserLanguage: chrome.i18n.getUILanguage(),
    settings: rest,
    excludedHostsCount: excludedHosts.length,
    counts: { sites: sites.length, stashedTabs: tabs.length, stashedGroups: groups.length },
    storageBytes,
    historyPermission,
    errors,
    gestures,
    now: Date.now(),
  });
}

/** Save the report as a text file the user can attach anywhere. */
export function downloadReport(report: string): void {
  const url = URL.createObjectURL(new Blob([report], { type: 'text/plain' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: 'tabivore-report.txt' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
