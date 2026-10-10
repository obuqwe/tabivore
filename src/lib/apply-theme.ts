import { colorSchemeFor, type ThemePref } from './color-scheme';
import { PALETTE_VARS, findPalette, paletteVars, resolveThemePref } from './palettes';

type ThemeRoot = Pick<HTMLElement, 'style'>;

/**
 * Auto, light and dark rely on the stylesheet's own `light-dark()` colors, so any palette overrides are
 * removed. A palette sets every token inline on the root, which wins over the stylesheet.
 */
export function applyTheme(pref: ThemePref, root: ThemeRoot = document.documentElement): void {
  const known = resolveThemePref(pref);
  for (const name of PALETTE_VARS) root.style.removeProperty(name);
  const palette = findPalette(known);
  if (palette) for (const [name, value] of Object.entries(paletteVars(palette))) root.style.setProperty(name, value);
  root.style.colorScheme = colorSchemeFor(known);
}
