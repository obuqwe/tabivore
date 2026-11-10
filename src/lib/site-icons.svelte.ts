/** The site icon cache as seen by the pages: one shared reactive copy, read once and kept up to date. */
import { siteIconsItem } from './site-icons';
import { iconKey, type IconCache } from './site-icons-core';

let icons = $state<IconCache>({});
let started = false;

function follow() {
  started = true;
  void siteIconsItem.getValue().then((value) => (icons = value)).catch(() => {});
  siteIconsItem.watch((value) => (icons = value ?? {}));
}

/** The kept icon for an address (a data: URL), or undefined when there is none. */
export function keptIcon(url: string): string | undefined {
  if (!started) follow();
  return icons[iconKey(url)]?.icon;
}
