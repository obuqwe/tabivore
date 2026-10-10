import { syncActionTitle } from './action';
import { ensureLocale } from './locale-prefs';
import type { Settings } from './storage';
import { setLanguage, setTimeFormat, t } from './t';

/** The settings the menus and the icon's tooltip depend on, remembered across worker restarts. */
const SHOWN_KEY = 'shownPrefs';
type Shown = { language: string; icon: boolean };

function create(props: chrome.contextMenus.CreateProperties): Promise<void> {
  return new Promise((resolve) => {
    chrome.contextMenus.create(props, () => {
      void chrome.runtime.lastError; // read it, or Chrome logs an unchecked error
      resolve();
    });
  });
}

async function build(): Promise<void> {
  await ensureLocale();
  await chrome.contextMenus.removeAll();
  // "page" alone only matches empty page areas, so list the other places a right-click can land.
  // Not "link": there the menu is about the link, not the tab. The tab strip itself cannot be extended.
  await create({
    id: 'stash-tab',
    title: t('menu.stashTab'),
    contexts: ['page', 'frame', 'editable', 'image', 'video', 'audio', 'action'],
  });
  // Right-click on the toolbar icon: a one-off stash that ignores "close after stashing".
  await create({ id: 'stash-tab-keep', title: t('menu.stashTabKeep'), contexts: ['action'] });
  await create({ id: 'stash-tab-close', title: t('menu.stashTabClose'), contexts: ['action'] });
  // The shelf lives on our new tab page; this reaches it even when the browser's standard new tab is back.
  await create({ id: 'open-shelf', title: t('menu.openShelf'), contexts: ['action'] });
  // With text selected the menu offers to keep it as a quote instead.
  await create({ id: 'stash-quote', title: t('menu.stashQuote'), contexts: ['selection'] });
  await create({ id: 'stash-link', title: t('menu.stashLink'), contexts: ['link'] });
}

let menusQueue: Promise<unknown> = Promise.resolve();

/**
 * Build the context menus. Install, browser start and a language change can all ask at once, and two
 * runs interleaved would create the same id twice: they go through one queue, so each starts from a clean slate.
 */
export function createMenus(): Promise<void> {
  const run = menusQueue.then(build);
  menusQueue = run.catch(() => {});
  return run;
}

let prefsQueue: Promise<unknown> = Promise.resolve();

/**
 * Make the menus and the icon's tooltip match the settings. What was last applied is kept in session
 * storage, not in a variable: a sleeping worker wakes up for a settings change with an empty memory,
 * and a variable there would make it believe nothing changed. Rebuilding is idempotent, so an unknown
 * state simply rebuilds.
 */
export function applyPrefs(settings: Pick<Settings, 'language' | 'timeFormat' | 'stashOnIconClick'>): Promise<void> {
  const run = prefsQueue.then(async () => {
    const stored = (await chrome.storage.session.get(SHOWN_KEY))[SHOWN_KEY] as Shown | undefined;
    const now: Shown = { language: settings.language, icon: settings.stashOnIconClick };
    if (stored && stored.language === now.language && stored.icon === now.icon) return;
    setLanguage(settings.language);
    setTimeFormat(settings.timeFormat);
    if (!stored || stored.language !== now.language) await createMenus();
    await syncActionTitle();
    await chrome.storage.session.set({ [SHOWN_KEY]: now });
  });
  prefsQueue = run.catch(() => {});
  return run;
}
