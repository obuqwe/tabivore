import { liveGroupsItem, stashedGroupsItem } from './shelf-storage';
import { t } from './t';
import { GROUP_MENU } from './messages';

/** Open browser groups and shelf-only cards are different destinations, even with identical names. */
export async function groupChoices() {
  const [groups, windows, saved, links] = await Promise.all([
    chrome.tabGroups.query({}), chrome.windows.getAll(), stashedGroupsItem.getValue(), liveGroupsItem.getValue(),
  ]);
  const normal = new Set(windows.filter((win) => !win.incognito).map((win) => win.id));
  const open = groups.filter((group) => normal.has(group.windowId));
  const items = [
    ...open.map((group) => ({ id: 'live:' + group.id, name: group.title, live: true })),
    ...saved.filter((card) => !open.some((group) => group.id === links[card.id]))
      .map((card) => ({ id: 'saved:' + card.id, name: card.title, live: false })),
  ];
  const counts = new Map<string, number>();
  return items.map(({ id, name, live }) => {
    const label = name || t('common.untitled');
    const title = live ? t('menu.openGroup', label) : t('menu.shelfGroup', label);
    const number = (counts.get(title) ?? 0) + 1;
    counts.set(title, number);
    return { id: GROUP_MENU + id, title: number === 1 ? title : title + ' (' + number + ')' };
  });
}

export function watchGroupMenus(refresh: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 150);
  };
  chrome.tabGroups.onCreated.addListener(schedule);
  chrome.tabGroups.onUpdated.addListener(schedule);
  chrome.tabGroups.onRemoved.addListener(schedule);
  stashedGroupsItem.watch(schedule);
  liveGroupsItem.watch(schedule);
}
