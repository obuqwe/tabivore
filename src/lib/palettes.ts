/**
 * Named color schemes ("palettes") that can be chosen in the settings instead of auto/light/dark.
 *
 * HOW TO ADD A PALETTE: append ONE object to PALETTES below (copy `nord`). Nothing else changes:
 * the settings list, the credits, the backup check and the contrast test all read this array.
 *
 *   id        lowercase letters, digits and dashes; stored in the settings, so never rename it
 *             (an id that is gone falls back to "auto"). One palette = one variant: a scheme that
 *             comes in a dark and a light form is two objects ('nord', 'nord-light').
 *   name      the author's own name for it, variant included ('Catppuccin Mocha'). Shown as is, never translated.
 *   family    the scheme it belongs to ('Catppuccin'). The settings list groups the variants by it and the
 *             credits show one line per family, so every variant of a family must carry the same family,
 *             author, license and url.
 *   variant   'dark' | 'light'. It becomes the page's `color-scheme`, so form controls and
 *             scrollbars match.
 *   author, license, url   shown in the settings under "Credits" (and in THIRD_PARTY_NOTICES.md at the repo root,
 *             which must get the licence notice of a new family too).
 *   tokens    EVERY token below, solid '#rrggbb' unless said otherwise:
 *     page, card, soft   three surfaces: the page, cards on it, and a tint between the two
 *     border, borderStrong   hairlines and input outlines; '#rrggbb' or 'rgba(r, g, b, a)'. borderStrong is the
 *                        outline of fields and must be 3:1 on page, card and soft (WCAG 1.4.11)
 *     text, secondary, muted   primary / second-level / quiet text. Each must be readable
 *                        (4.5:1) on page, card, soft and under `hover`
 *     hover              'rgba(r, g, b, a)' laid over any surface while it is hovered
 *     accent             links, icon highlights, focus ring; also used as TEXT on page, card, soft and under
 *                        `hover` (4.5:1, which also gives the 3:1 the focus ring needs)
 *     danger             error text and destructive actions (4.5:1 on page, card, soft and under `hover`)
 *     accentSolid, onSolid   fill of a primary button and the text on it (4.5:1 together)
 *     avatars            8 pairs for the letter tiles of sites without an icon: bg + fg (4.5:1)
 *   Where a source value fails the contrast test, change ONLY that role by the smallest step
 *   towards contrast and say so in a comment: "adjusted for contrast from #xxxxxx".
 *   `npm test` (tests/palettes.test.ts) checks all of this for every palette.
 */

import type { ThemePref } from './color-scheme';

export interface PaletteTokens {
  page: string;
  card: string;
  soft: string;
  border: string;
  borderStrong: string;
  text: string;
  secondary: string;
  muted: string;
  hover: string;
  accent: string;
  danger: string;
  accentSolid: string;
  onSolid: string;
  /** Letter tiles, index 0-7: background and text. */
  avatars: readonly (readonly [bg: string, fg: string])[];
}

export interface Palette {
  id: string;
  name: string;
  /** The scheme this palette belongs to ('Catppuccin' for Latte, Frappé, Macchiato and Mocha): groups the selector and the credits. */
  family: string;
  variant: 'light' | 'dark';
  author: string;
  license: string;
  url: string;
  tokens: PaletteTokens;
}

/** The names the stylesheets use ("--page", "--border-strong"...) for each token. */
const VAR_NAMES = {
  page: '--page',
  card: '--card',
  soft: '--soft',
  border: '--border',
  borderStrong: '--border-strong',
  text: '--text',
  secondary: '--secondary',
  muted: '--muted',
  hover: '--hover',
  accent: '--accent',
  danger: '--danger',
  accentSolid: '--accent-solid',
  onSolid: '--on-solid',
} as const satisfies Record<Exclude<keyof PaletteTokens, 'avatars'>, string>;

export const AVATAR_COUNT = 8;

/** Every custom property a palette sets: what applying a palette overrides, and what clearing one removes. */
export const PALETTE_VARS: readonly string[] = [
  ...Object.values(VAR_NAMES),
  ...Array.from({ length: AVATAR_COUNT }, (_, i) => [`--av${i}-bg`, `--av${i}-fg`]).flat(),
];

/** The CSS custom properties (name -> value) that make a palette. */
export function paletteVars(palette: Palette): Record<string, string> {
  const out: Record<string, string> = {};
  const { avatars, ...plain } = palette.tokens;
  for (const [token, name] of Object.entries(VAR_NAMES)) out[name] = plain[token as keyof typeof VAR_NAMES];
  avatars.forEach(([bg, fg], i) => {
    out[`--av${i}-bg`] = bg;
    out[`--av${i}-fg`] = fg;
  });
  return out;
}

export const PALETTES: readonly Palette[] = [
  {
    id: 'nord',
    name: 'Nord',
    family: 'Nord',
    variant: 'dark',
    author: 'Sven Greb (Arctic Ice Studio)',
    license: 'MIT',
    url: 'https://www.nordtheme.com',
    tokens: {
      page: '#2e3440', // nord0, Polar Night
      card: '#3b4252', // nord1
      soft: '#353b49', // halfway between nord0 and nord1
      border: 'rgba(216, 222, 233, 0.14)', // nord4
      borderStrong: 'rgba(216, 222, 233, 0.49)', // input outline, 3:1 on page, card and soft (was 0.3 alpha)
      text: '#eceff4', // nord6, Snow Storm
      secondary: '#d8dee9', // nord4
      muted: '#c0c9d8', // adjusted for contrast from #616e88 (nord3 lightened; the Nord originals are too dark to read on nord1)
      hover: 'rgba(216, 222, 233, 0.08)',
      accent: '#95c7d5', // adjusted for contrast from #88c0d0 (nord8, Frost; 4.5:1 under the hover tint)
      danger: '#f1aeb5', // adjusted for contrast from #bf616a (nord11, Aurora; 2.5:1 on nord1); shifted again for hover contrast
      accentSolid: '#88c0d0', // nord8
      onSolid: '#2e3440', // nord0
      // Aurora and Frost hues: background is the hue at 30% over nord0, text is the hue mixed 75% towards nord6.
      avatars: [
        ['#5a424d', '#e1ccd2'], // red
        ['#3d4556', '#c9cfd9'], // grey
        ['#3c4b60', '#c9d4e2'], // blue
        ['#564f61', '#ded7e2'], // purple
        ['#5f4d4e', '#e5d5d3'], // orange
        ['#515d57', '#dae3da'], // green
        ['#676157', '#ece6da'], // yellow
        ['#4b5d65', '#d5e2e6'], // teal
      ],
    },
  },
  {
    id: 'nord-light',
    name: 'Nord Light',
    family: 'Nord',
    variant: 'light',
    author: 'Sven Greb (Arctic Ice Studio)',
    license: 'MIT',
    url: 'https://www.nordtheme.com',
    tokens: {
      page: '#e5e9f0', // nord5, Snow Storm
      card: '#eceff4', // nord6
      soft: '#e8ecf2', // halfway between nord5 and nord6
      border: 'rgba(46, 52, 64, 0.14)', // nord0
      borderStrong: 'rgba(46, 52, 64, 0.56)', // input outline, 3:1 on page, card and soft (was 0.32 alpha)
      text: '#2e3440', // nord0, Polar Night
      secondary: '#434c5e', // nord2
      muted: '#4c566a', // nord3
      hover: 'rgba(46, 52, 64, 0.07)',
      accent: '#446288', // adjusted for contrast from #5e81ac (nord10, Frost; 3.3:1 on nord5); shifted again for hover contrast
      danger: '#9f424b', // adjusted for contrast from #bf616a (nord11, Aurora; 3.4:1 on nord5); shifted again for hover contrast
      accentSolid: '#4a6a94', // adjusted for contrast from #5e81ac (nord10)
      onSolid: '#eceff4', // nord6
      // Aurora and Frost hues: background is the hue at 22% over nord6, text is the hue mixed 75% towards nord0.
      avatars: [
        ['#e2d0d6', '#523f4b'], // red
        ['#cdd3dc', '#3b4352'], // grey
        ['#cdd7e4', '#3a475b'], // blue
        ['#e0dae4', '#504b5b'], // purple
        ['#e6d8d7', '#57494c'], // orange
        ['#dce4dd', '#4b5753'], // green
        ['#ece7dd', '#5d5a53'], // yellow
        ['#d8e4e7', '#46565f'], // teal
      ],
    },
  },
  // Tokyo Night: values from the README tables of enkia/tokyo-night-vscode-theme (MIT, Enkia 2018-present); the surfaces
  // the README does not list come from the theme JSON files (themes/*.json). Where the two disagree the JSON wins.
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    family: 'Tokyo Night',
    variant: 'dark',
    author: 'Enkia',
    license: 'MIT',
    url: 'https://github.com/enkia/tokyo-night-vscode-theme',
    tokens: {
      page: '#1a1b26', // editor background (the Night background)
      card: '#24283b', // the Storm background, as the raised surface (the Night theme's own panels are darker)
      soft: '#1f2231', // halfway between the Night background and the card surface
      border: 'rgba(169, 177, 214, 0.14)', // editor foreground
      borderStrong: 'rgba(169, 177, 214, 0.54)', // input outline, 3:1 on page, card and soft (was 0.3 alpha)
      text: '#c0caf5', // variables, terminal white
      secondary: '#a9b1d6', // editor foreground
      muted: '#9aa5ce', // markdown and HTML text
      hover: 'rgba(169, 177, 214, 0.08)',
      accent: '#7aa2f7', // function names, terminal blue
      danger: '#f7768e', // keywords, terminal red
      accentSolid: '#7aa2f7', // terminal blue
      onSolid: '#1a1b26', // editor background
      // Terminal and syntax colors. Background is the hue at 30% over the Night background, text is the hue mixed 75% towards the variable color #c0caf5.
      avatars: [
        ['#5c3645', '#ceb5db'], // red (#f7768e)
        ['#2c2f44', '#a6afda'], // grey (#565f89)
        ['#374465', '#afc0f6'], // blue (#7aa2f7)
        ['#4a4165', '#bfbef6'], // purple (#bb9af7)
        ['#5f4239', '#d0bfd1'], // orange (#ff9e64)
        ['#42513a', '#b8cbd2'], // green (#9ece6a)
        ['#55473a', '#c8c3d2'], // yellow (#e0af68)
        ['#355457', '#adceea'], // teal (#73daca)
      ],
    },
  },
  {
    id: 'tokyo-night-storm',
    name: 'Tokyo Night Storm',
    family: 'Tokyo Night',
    variant: 'dark',
    author: 'Enkia',
    license: 'MIT',
    url: 'https://github.com/enkia/tokyo-night-vscode-theme',
    tokens: {
      page: '#24283b', // editor background (the Storm background)
      card: '#292e42', // editor.lineHighlightBackground of the Storm theme JSON
      soft: '#272b3f', // halfway between the Storm background and the card surface
      border: 'rgba(169, 177, 214, 0.14)', // editor foreground
      borderStrong: 'rgba(169, 177, 214, 0.56)', // input outline, 3:1 on page, card and soft (was 0.3 alpha)
      text: '#c0caf5', // variables, terminal white
      secondary: '#a9b1d6', // editor foreground
      muted: '#9aa5ce', // markdown and HTML text
      hover: 'rgba(169, 177, 214, 0.08)',
      accent: '#7aa2f7', // function names, terminal blue
      danger: '#f77b93', // adjusted for contrast from #f7768e (keywords, terminal red; 4.5:1 under the hover tint)
      accentSolid: '#7aa2f7', // terminal blue
      onSolid: '#24283b', // editor background
      // Terminal and syntax colors. Background is the hue at 28% over the Storm background, text is the hue mixed 75% towards the variable color #c0caf5.
      avatars: [
        ['#5f3e52', '#ceb5db'], // red (#f7768e)
        ['#323751', '#a6afda'], // grey (#565f89)
        ['#3c4a70', '#afc0f6'], // blue (#7aa2f7)
        ['#4e4870', '#bfbef6'], // purple (#bb9af7)
        ['#614946', '#d0bfd1'], // orange (#ff9e64)
        ['#465648', '#b8cbd2'], // green (#9ece6a)
        ['#594e48', '#c8c3d2'], // yellow (#e0af68)
        ['#3a5a63', '#adceea'], // teal (#73daca)
      ],
    },
  },
  {
    id: 'tokyo-night-light',
    name: 'Tokyo Night Light',
    family: 'Tokyo Night',
    variant: 'light',
    author: 'Enkia',
    license: 'MIT',
    url: 'https://github.com/enkia/tokyo-night-vscode-theme',
    tokens: {
      page: '#e6e7ed', // editor background
      card: '#d6d8df', // sidebar and panel background of the theme JSON (the palette has no lighter surface)
      soft: '#dee0e6', // halfway between the editor background and the panel background
      border: 'rgba(52, 59, 88, 0.14)', // editor foreground
      borderStrong: 'rgba(52, 59, 88, 0.61)', // input outline, 3:1 on page, card and soft (was 0.32 alpha)
      text: '#343b58', // editor foreground
      secondary: '#40434f', // markdown and HTML text
      muted: '#484c61', // from the theme JSON; README comment grey #6c6e75 is too faint on the panel
      hover: 'rgba(52, 59, 88, 0.07)',
      accent: '#2755a3', // adjusted for contrast from #2959aa (function names, terminal blue; 4.5:1 under the hover tint)
      danger: '#88414f', // adjusted for contrast from #8c4351 (keywords, terminal red; 4.5:1 under the hover tint)
      accentSolid: '#2959aa', // terminal blue
      onSolid: '#e6e7ed', // editor background
      // Terminal and syntax colors. Background is the hue at 22% over the editor background, text is the hue mixed 75% towards the editor foreground #343b58.
      avatars: [
        ['#d2c3cb', '#4a3d56'], // red (#8c4351)
        ['#cbccd3', '#42485f'], // grey (#6c6e75)
        ['#bcc8de', '#31436d'], // blue (#2959aa)
        ['#c7c2d8', '#3e3c66'], // purple (#5a3e8e)
        ['#d4c6c1', '#4d404c'], // orange (#965027)
        ['#c0c9bc', '#354445'], // green (#385f0d)
        ['#d3c9bd', '#4b4447'], // yellow (#8f5e15)
        ['#bfcacd', '#344559'], // teal (#33635c)
      ],
    },
  },
  // Catppuccin: every value is the hex of palette.json from catppuccin/palette (MIT, Catppuccin 2021).
  {
    id: 'catppuccin-latte',
    name: 'Catppuccin Latte',
    family: 'Catppuccin',
    variant: 'light',
    author: 'Catppuccin',
    license: 'MIT',
    url: 'https://github.com/catppuccin/palette',
    tokens: {
      page: '#eff1f5', // base
      card: '#e6e9ef', // mantle
      soft: '#ebedf2', // halfway between base and mantle
      border: 'rgba(76, 79, 105, 0.14)', // text
      borderStrong: 'rgba(76, 79, 105, 0.66)', // input outline, 3:1 on page, card and soft (was 0.32 alpha)
      text: '#4c4f69', // text
      secondary: '#595c73', // subtext1; darkened from #5c5f77 to stay above muted
      muted: '#5f6175', // adjusted for contrast from #6c6f85 (subtext0)
      hover: 'rgba(76, 79, 105, 0.07)',
      accent: '#0d55e3', // adjusted for contrast from #1e66f5 (blue); shifted again for hover contrast
      danger: '#c40e35', // adjusted for contrast from #d20f39 (red); shifted again for hover contrast
      accentSolid: '#1862f5', // adjusted for contrast from #1e66f5 (blue)
      onSolid: '#eff1f5', // base
      // Catppuccin accents. Background is the hue at 20% over base, text is the hue mixed 75% towards text.
      avatars: [
        ['#e9c4cf', '#6e3f5d'], // red (#d20f39)
        ['#d8dae1', '#585b74'], // grey (#7c7f93)
        ['#c5d5f5', '#41558c'], // blue (#1e66f5)
        ['#daccf4', '#5b4a8b'], // purple (#8839ef)
        ['#f2d5c6', '#795452'], // orange (#fe640b)
        ['#cce1cd', '#49635a'], // green (#40a02b)
        ['#ecddca', '#715f56'], // yellow (#df8e1d)
        ['#c4dee3', '#3f6075'], // teal (#179299)
      ],
    },
  },
  {
    id: 'catppuccin-frappe',
    name: 'Catppuccin Frappé',
    family: 'Catppuccin',
    variant: 'dark',
    author: 'Catppuccin',
    license: 'MIT',
    url: 'https://github.com/catppuccin/palette',
    tokens: {
      page: '#303446', // base
      card: '#414559', // surface0
      soft: '#393d50', // halfway between base and surface0
      border: 'rgba(198, 208, 245, 0.14)', // text
      borderStrong: 'rgba(198, 208, 245, 0.56)', // input outline, 3:1 on page, card and soft (was 0.3 alpha)
      text: '#c6d0f5', // text
      secondary: '#bcc5e5', // adjusted for contrast from #b5bfe2 (subtext1); lightened from #bac3e4 to stay above muted
      muted: '#bdc3db', // adjusted for contrast from #a5adce (subtext0)
      hover: 'rgba(198, 208, 245, 0.08)',
      accent: '#aec3f3', // adjusted for contrast from #8caaee (blue); shifted again for hover contrast
      danger: '#f1b4b5', // adjusted for contrast from #e78284 (red); shifted again for hover contrast
      accentSolid: '#8caaee', // blue
      onSolid: '#303446', // base
      // Catppuccin accents. Background is the hue at 24% over base, text is the hue mixed 75% towards text.
      avatars: [
        ['#5c4755', '#cebdd9'], // red (#e78284)
        ['#484d62', '#bac3e7'], // grey (#949cbb)
        ['#46506e', '#b8c7f3'], // blue (#8caaee)
        ['#554d6c', '#c7c4f1'], // purple (#ca9ee6)
        ['#5e4e52', '#d0c4d5'], // orange (#ef9f76)
        ['#4c5a56', '#bed0da'], // green (#a6d189)
        ['#5b5858', '#cecedc'], // yellow (#e5c890)
        ['#435863', '#b5cee7'], // teal (#81c8be)
      ],
    },
  },
  {
    id: 'catppuccin-macchiato',
    name: 'Catppuccin Macchiato',
    family: 'Catppuccin',
    variant: 'dark',
    author: 'Catppuccin',
    license: 'MIT',
    url: 'https://github.com/catppuccin/palette',
    tokens: {
      page: '#24273a', // base
      card: '#363a4f', // surface0
      soft: '#2d3145', // halfway between base and surface0
      border: 'rgba(202, 211, 245, 0.14)', // text
      borderStrong: 'rgba(202, 211, 245, 0.49)', // input outline, 3:1 on page, card and soft (was 0.3 alpha)
      text: '#cad3f5', // text
      secondary: '#b8c0e0', // subtext1
      muted: '#acb4cf', // adjusted for contrast from #a5adcb (subtext0)
      hover: 'rgba(202, 211, 245, 0.08)',
      accent: '#96b5f5', // adjusted for contrast from #8aadf4 (blue; 4.5:1 under the hover tint)
      danger: '#f19fab', // adjusted for contrast from #ed8796 (red; 4.5:1 under the hover tint)
      accentSolid: '#8aadf4', // blue
      onSolid: '#24273a', // base
      // Catppuccin accents. Background is the hue at 30% over base, text is the hue mixed 75% towards text.
      avatars: [
        ['#604456', '#d3c0dd'], // red (#ed8796)
        ['#454a60', '#bcc5e6'], // grey (#939ab7)
        ['#434f72', '#bacaf5'], // blue (#8aadf4)
        ['#554b72', '#c9c6f5'], // purple (#c6a0f6)
        ['#634e4f', '#d5c9d8'], // orange (#f5a97f)
        ['#4b5d55', '#c1d5dd'], // green (#a6da95)
        ['#615b58', '#d3d3e0'], // yellow (#eed49f)
        ['#435b65', '#bad4ea'], // teal (#8bd5ca)
      ],
    },
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    family: 'Catppuccin',
    variant: 'dark',
    author: 'Catppuccin',
    license: 'MIT',
    url: 'https://github.com/catppuccin/palette',
    tokens: {
      page: '#1e1e2e', // base
      card: '#313244', // surface0
      soft: '#282839', // halfway between base and surface0
      border: 'rgba(205, 214, 244, 0.14)', // text
      borderStrong: 'rgba(205, 214, 244, 0.46)', // input outline, 3:1 on page, card and soft (was 0.3 alpha)
      text: '#cdd6f4', // text
      secondary: '#bac2de', // subtext1
      muted: '#a6adc8', // subtext0
      hover: 'rgba(205, 214, 244, 0.08)',
      accent: '#89b4fa', // blue
      danger: '#f38daa', // adjusted for contrast from #f38ba8 (red; 4.5:1 under the hover tint)
      accentSolid: '#89b4fa', // blue
      onSolid: '#1e1e2e', // base
      // Catppuccin accents. Background is the hue at 30% over base, text is the hue mixed 75% towards text.
      avatars: [
        ['#5e3f53', '#d7c3e1'], // red (#f38ba8)
        ['#414356', '#bfc7e4'], // grey (#9399b2)
        ['#3e4b6b', '#bccef6'], // blue (#89b4fa)
        ['#52476a', '#cdcaf5'], // purple (#cba6f7)
        ['#604b49', '#d8cdd9'], // orange (#fab387)
        ['#475951', '#c3d9df'], // green (#a6e3a1)
        ['#605955', '#d8d9e3'], // yellow (#f9e2af)
        ['#415960', '#bfd9ec'], // teal (#94e2d5)
      ],
    },
  },
  // Solarized: sRGB hex values from the README of altercation/solarized (MIT, Ethan Schoonover 2011).
  {
    id: 'solarized-dark',
    name: 'Solarized Dark',
    family: 'Solarized',
    variant: 'dark',
    author: 'Ethan Schoonover',
    license: 'MIT',
    url: 'https://ethanschoonover.com/solarized/',
    tokens: {
      page: '#002b36', // base03
      card: '#073642', // base02, background highlights
      soft: '#04313c', // halfway between base03 and base02
      border: 'rgba(147, 161, 161, 0.14)', // base1
      borderStrong: 'rgba(147, 161, 161, 0.68)', // input outline, 3:1 on page, card and soft (was 0.3 alpha)
      text: '#fdf6e3', // base3, the lightest mono tone
      secondary: '#eee8d5', // base2
      muted: '#98a5a5', // adjusted for contrast from #93a1a1 (base1, emphasized content (the usual body text base0 is too faint on base02))
      hover: 'rgba(147, 161, 161, 0.08)',
      accent: '#5baae2', // adjusted for contrast from #268bd2 (blue); shifted again for hover contrast
      danger: '#eb8685', // adjusted for contrast from #dc322f (red); shifted again for hover contrast
      accentSolid: '#2f93d9', // adjusted for contrast from #268bd2 (blue)
      onSolid: '#002b36', // base03
      // Solarized accents. Background is the hue at 30% over base03, text is the hue mixed 75% towards base2.
      avatars: [
        ['#422d34', '#eabbac'], // red (#dc322f)
        ['#1a3f49', '#c9cabd'], // grey (#586e75)
        ['#0b4865', '#bcd1d4'], // blue (#268bd2)
        ['#204061', '#cecad1'], // purple (#6c71c4)
        ['#3d352c', '#e5c1a5'], // orange (#cb4b16)
        ['#284c26', '#d4d4a0'], // green (#859900)
        ['#364726', '#e0d0a0'], // yellow (#b58900)
        ['#0d4e53', '#bdd6c6'], // teal (#2aa198)
      ],
    },
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    family: 'Solarized',
    variant: 'light',
    author: 'Ethan Schoonover',
    license: 'MIT',
    url: 'https://ethanschoonover.com/solarized/',
    tokens: {
      page: '#fdf6e3', // base3
      card: '#eee8d5', // base2, background highlights (the palette has no lighter surface)
      soft: '#f6efdc', // halfway between base3 and base2
      border: 'rgba(7, 54, 66, 0.14)', // base02
      borderStrong: 'rgba(7, 54, 66, 0.54)', // input outline, 3:1 on page, card and soft (was 0.32 alpha)
      text: '#002b36', // base03
      secondary: '#073642', // base02 (the usual body text base00 is too faint on base2)
      muted: '#50646b', // adjusted for contrast from #586e75 (base01, emphasized content)
      hover: 'rgba(7, 54, 66, 0.07)',
      accent: '#1c6599', // adjusted for contrast from #268bd2 (blue); shifted again for hover contrast
      danger: '#ba221f', // adjusted for contrast from #dc322f (red); shifted again for hover contrast
      accentSolid: '#2076b3', // adjusted for contrast from #268bd2 (blue)
      onSolid: '#fdf6e3', // base3
      // Solarized accents. Background is the hue at 22% over base3, text is the hue mixed 75% towards base02.
      avatars: [
        ['#f6cbbb', '#3c353d'], // red (#dc322f)
        ['#e6e3d4', '#2a515a'], // grey (#93a1a1)
        ['#cededf', '#0f4b66'], // blue (#268bd2)
        ['#ddd9dc', '#204563'], // purple (#6c71c4)
        ['#f2d0b6', '#383b37'], // orange (#cb4b16)
        ['#e3e2b1', '#274f32'], // green (#859900)
        ['#eddeb1', '#334b32'], // yellow (#b58900)
        ['#cfe3d3', '#105158'], // teal (#2aa198)
      ],
    },
  },
  // Gruvbox, medium contrast: hex values from colors/gruvbox.vim of morhetz/gruvbox. The repository has no LICENSE file;
  // the licence is "MIT" in package.json and "MIT/X11" in the README, and no year or copyright holder line exists.
  {
    id: 'gruvbox-dark',
    name: 'Gruvbox Dark',
    family: 'Gruvbox',
    variant: 'dark',
    author: 'morhetz (Pavel Pertsev)',
    license: 'MIT',
    url: 'https://github.com/morhetz/gruvbox',
    tokens: {
      page: '#282828', // dark0 (medium contrast)
      card: '#3c3836', // dark1
      soft: '#32302f', // halfway between dark0 and dark1
      border: 'rgba(213, 196, 161, 0.14)', // light2
      borderStrong: 'rgba(213, 196, 161, 0.53)', // input outline, 3:1 on page, card and soft (was 0.3 alpha)
      text: '#ebdbb2', // light1 (fg1)
      secondary: '#d5c4a1', // light2 (fg2)
      muted: '#bdaf94', // adjusted for contrast from #bdae93 (light3 (fg3))
      hover: 'rgba(213, 196, 161, 0.08)',
      accent: '#9bb7ac', // adjusted for contrast from #83a598 (bright blue); shifted again for hover contrast
      danger: '#fd9386', // adjusted for contrast from #fb4934 (bright red); shifted again for hover contrast
      accentSolid: '#83a598', // bright blue
      onSolid: '#282828', // dark0
      // Gruvbox bright colors. Background is the hue at 30% over dark0, text is the hue mixed 75% towards light1.
      avatars: [
        ['#67322c', '#efb793'], // red (#fb4934)
        ['#48433f', '#d5c5a3'], // grey (#928374)
        ['#434e4a', '#d1ceac'], // blue (#83a598)
        ['#5b444b', '#e5c6ac'], // purple (#d3869b)
        ['#684224', '#f0c48c'], // orange (#fe8019)
        ['#535427', '#ded38f'], // green (#b8bb26)
        ['#67552a', '#efd491'], // yellow (#fabd2f)
        ['#475641', '#d4d4a5'], // teal (#8ec07c)
      ],
    },
  },
  {
    id: 'gruvbox-light',
    name: 'Gruvbox Light',
    family: 'Gruvbox',
    variant: 'light',
    author: 'morhetz (Pavel Pertsev)',
    license: 'MIT',
    url: 'https://github.com/morhetz/gruvbox',
    tokens: {
      page: '#fbf1c7', // light0 (medium contrast)
      card: '#ebdbb2', // light1 (the palette has no lighter surface)
      soft: '#f3e6bd', // halfway between light0 and light1
      border: 'rgba(60, 56, 54, 0.14)', // dark1
      borderStrong: 'rgba(60, 56, 54, 0.59)', // input outline, 3:1 on page, card and soft (was 0.32 alpha)
      text: '#3c3836', // dark1 (fg1)
      secondary: '#504945', // dark2 (fg2)
      muted: '#625851', // adjusted for contrast from #665c54 (dark3 (fg3))
      hover: 'rgba(60, 56, 54, 0.07)',
      accent: '#076374', // adjusted for contrast from #076678 (faded blue; 4.5:1 under the hover tint)
      danger: '#9d0006', // faded red
      accentSolid: '#076678', // faded blue
      onSolid: '#fbf1c7', // light0
      // Gruvbox faded colors. Background is the hue at 22% over light0, text is the hue mixed 75% towards dark0.
      avatars: [
        ['#e6bc9d', '#451e20'], // red (#9d0006)
        ['#dfd4b1', '#3d3a37'], // grey (#7c6f64)
        ['#c5d2b6', '#20383c'], // blue (#076678)
        ['#e3cab4', '#422e3a'], // purple (#8f3f71)
        ['#eac99c', '#4a2d1f'], // orange (#af3a03)
        ['#ded69e', '#3c3b22'], // green (#79740e)
        ['#ecd6a0', '#4b3c23'], // yellow (#b57614)
        ['#d2d7af', '#2f3d34'], // teal (#427b58)
      ],
    },
  },
];

/** One scheme with all its variants, in the order of PALETTES. */
export interface PaletteFamily {
  name: string;
  author: string;
  license: string;
  url: string;
  palettes: Palette[];
}

/** PALETTES grouped by family: what the settings list and the credits show. */
export const PALETTE_FAMILIES: readonly PaletteFamily[] = PALETTES.reduce<PaletteFamily[]>((families, palette) => {
  const known = families.find((f) => f.name === palette.family);
  if (known) known.palettes.push(palette);
  else families.push({ name: palette.family, author: palette.author, license: palette.license, url: palette.url, palettes: [palette] });
  return families;
}, []);

export const findPalette = (id: unknown): Palette | undefined =>
  typeof id === 'string' ? PALETTES.find((p) => p.id === id) : undefined;

const isSystemTheme = (value: unknown): boolean => value === 'auto' || value === 'light' || value === 'dark';

/** Is this a theme we know: auto, light, dark or the id of a palette that exists? */
export const isThemePref = (value: unknown): value is ThemePref => isSystemTheme(value) || findPalette(value) !== undefined;

/** The theme to use for a stored value: unknown ids (a palette since removed, an old backup) become "auto". */
export const resolveThemePref = (value: unknown): ThemePref => (isThemePref(value) ? value : 'auto');
