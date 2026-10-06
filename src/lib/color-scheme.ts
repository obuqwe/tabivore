export type ThemePref = 'auto' | 'light' | 'dark';

/** The `color-scheme` that gives the theme: "auto" lets the system's day/night setting decide. */
export const colorSchemeFor = (pref: ThemePref): string => (pref === 'auto' ? 'light dark' : pref);
