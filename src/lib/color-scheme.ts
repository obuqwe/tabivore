import { findPalette } from './palettes';

/** "auto", "light" or "dark", or the id of a palette from palettes.ts. */
export type ThemePref = 'auto' | 'light' | 'dark' | (string & {});

/**
 * The `color-scheme` that gives the theme: "auto" lets the system's day/night setting decide,
 * a palette is always its own variant. An id we do not know is treated as "auto".
 */
export const colorSchemeFor = (pref: ThemePref): string => {
  if (pref === 'light' || pref === 'dark') return pref;
  return findPalette(pref)?.variant ?? 'light dark';
};
