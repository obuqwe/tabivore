import { colorSchemeFor, type ThemePref } from './color-scheme';
import { loadSettings, watchSettings } from './storage';

const CACHE_KEY = 'tabivore-theme';

export function applyTheme(pref: ThemePref, root: HTMLElement = document.documentElement): void {
  root.style.colorScheme = colorSchemeFor(pref);
}

function remember(pref: ThemePref): void {
  try {
    localStorage.setItem(CACHE_KEY, pref);
  } catch {
    // storage blocked: the theme is then applied a moment later, from the settings
  }
}

/**
 * For our own pages. Applies the last theme from a local copy straight away, so the page does
 * not flash in the wrong one, then confirms it from the settings and follows later changes.
 */
export function initTheme(): void {
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached === 'light' || cached === 'dark' || cached === 'auto') applyTheme(cached);
  } catch {
    // see remember()
  }
  const apply = (pref: ThemePref) => {
    applyTheme(pref);
    remember(pref);
  };
  void loadSettings().then((settings) => apply(settings.theme));
  watchSettings((settings) => apply(settings.theme));
}
