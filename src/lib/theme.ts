import { applyTheme } from './apply-theme';
import type { ThemePref } from './color-scheme';
import { resolveThemePref } from './palettes';
import { loadSettings, watchSettings } from './storage';

const CACHE_KEY = 'tabivore-theme';

function remember(pref: ThemePref): void {
  try {
    localStorage.setItem(CACHE_KEY, pref);
  } catch {
    // storage blocked: the theme is then applied a moment later, from the settings
  }
}

/**
 * For our own pages. Applies the last theme from a local copy straight away, so the page does
 * not flash in the wrong one (the palettes themselves are part of the script, so an id is enough
 * to cache), then confirms it from the settings and follows later changes.
 */
export function initTheme(): void {
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) applyTheme(cached);
  } catch {
    // see remember()
  }
  const apply = (stored: ThemePref) => {
    const pref = resolveThemePref(stored);
    applyTheme(pref);
    remember(pref);
  };
  void loadSettings().then((settings) => apply(settings.theme));
  watchSettings((settings) => apply(settings.theme));
}
