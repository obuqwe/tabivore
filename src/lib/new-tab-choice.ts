/**
 * Whether a tab showing our new tab page keeps it, or hands the tab to the browser's own page. The manifest
 * override cannot be switched off while the extension runs, so with the setting off the page steps aside itself.
 * No browser APIs here, so it can be unit-tested as it is.
 */

/** Added by openOwnPage: the shelf was opened on purpose, so it stays whatever the setting says. */
export const SHELF_PARAM = 'shelf';

/**
 * Chromium's own new tab page under its real address: chrome://newtab would come back to us, this one does not.
 * Firefox lets no extension open about:newtab or about:home, so there the page stays empty instead.
 */
export const CHROMIUM_NEW_TAB = 'chrome://new-tab-page/';

/** True when an address of ours carries SHELF_PARAM in its query. */
export function hasShelfParam(url: string): boolean {
  const query = url.split('#')[0]!.split('?')[1];
  return query !== undefined && new URLSearchParams(query).has(SHELF_PARAM);
}

import { followValue, type ValueSource } from './stored-core';

/** A blank override page may already be open when the shelf is enabled elsewhere. */
export function mountWhenEnabled(source: ValueSource<{ showShelfOnNewTab: boolean }>, mount: () => void): void {
  const stop = followValue(source, (settings) => {
    if (!settings.showShelfOnNewTab) return;
    stop();
    mount();
  }, () => {});
}

export type NewTabAction = 'shelf' | 'browser' | 'blank';

export function newTabAction(search: string, showShelf: boolean, firefox: boolean): NewTabAction {
  if (showShelf || new URLSearchParams(search).has(SHELF_PARAM)) return 'shelf';
  return firefox ? 'blank' : 'browser';
}
