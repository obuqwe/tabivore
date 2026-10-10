import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blend, contrastRatio, isHexColor, parseColor } from '../src/lib/contrast';
import { colorSchemeFor } from '../src/lib/color-scheme';
import { AVATAR_COUNT, PALETTES, PALETTE_FAMILIES, PALETTE_VARS, findPalette, paletteVars, resolveThemePref } from '../src/lib/palettes';
import { applyTheme } from '../src/lib/apply-theme';

const TEXT_ROLES = ['text', 'secondary', 'muted'] as const;
const SOLID = ['page', 'card', 'soft', 'text', 'secondary', 'muted', 'accent', 'danger', 'accentSolid', 'onSolid'] as const;
const TRANSLUCENT_OK = ['border', 'borderStrong', 'hover'] as const;

describe('contrast', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
  });

  it('lays a translucent color over its background first', () => {
    expect(blend('rgba(0, 0, 0, 0.5)', '#ffffff')).toBe('#808080');
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('nope')).toBeNull();
  });
});

describe('palettes', () => {
  it('have unique, well-formed ids and the author data', () => {
    const ids = PALETTES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PALETTES) {
      expect(p.id, p.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(['system', 'auto', 'light', 'dark']).not.toContain(p.id);
      expect(['light', 'dark']).toContain(p.variant);
      for (const field of [p.name, p.family, p.author, p.license]) expect(field.trim(), p.id).not.toBe('');
      expect(p.url, p.id).toMatch(/^https:\/\//);
    }
  });

  it('have unique names and a family, and the variants of a family share their credits', () => {
    expect(new Set(PALETTES.map((p) => p.name)).size).toBe(PALETTES.length);
    for (const p of PALETTES) {
      const first = PALETTES.find((q) => q.family === p.family)!;
      expect([p.author, p.license, p.url], p.id).toEqual([first.author, first.license, first.url]);
    }
    expect(PALETTE_FAMILIES.map((f) => f.name)).toEqual([...new Set(PALETTES.map((p) => p.family))]);
    expect(PALETTE_FAMILIES.flatMap((f) => f.palettes.map((p) => p.id)).sort()).toEqual(PALETTES.map((p) => p.id).sort());
  });

  it('keep the backgrounds the authors name', () => {
    const page = (id: string) => findPalette(id)?.tokens.page;
    expect(page('tokyo-night')).toBe('#1a1b26');
    expect(page('tokyo-night-storm')).toBe('#24283b');
    expect(page('tokyo-night-light')).toBe('#e6e7ed');
    expect(page('catppuccin-mocha')).toBe('#1e1e2e');
    expect(page('solarized-dark')).toBe('#002b36');
    expect(page('solarized-light')).toBe('#fdf6e3');
    expect(page('gruvbox-dark')).toBe('#282828');
    expect(page('gruvbox-light')).toBe('#fbf1c7');
  });

  it('carry the expected set of ids', () => {
    expect(PALETTES.map((p) => p.id)).toEqual([
      'nord', 'nord-light', 'tokyo-night', 'tokyo-night-storm', 'tokyo-night-light',
      'catppuccin-latte', 'catppuccin-frappe', 'catppuccin-macchiato', 'catppuccin-mocha',
      'solarized-dark', 'solarized-light', 'gruvbox-dark', 'gruvbox-light',
    ]);
  });

  it('define every token with a valid color', () => {
    for (const p of PALETTES) {
      for (const key of SOLID) expect(isHexColor(p.tokens[key]), `${p.id} ${key}`).toBe(true);
      for (const key of TRANSLUCENT_OK) expect(parseColor(p.tokens[key]), `${p.id} ${key}`).not.toBeNull();
      expect(p.tokens.hover, p.id).toMatch(/^rgba\(/);
      expect(p.tokens.avatars, p.id).toHaveLength(AVATAR_COUNT);
      for (const [bg, fg] of p.tokens.avatars) {
        expect(isHexColor(bg), `${p.id} avatar bg ${bg}`).toBe(true);
        expect(isHexColor(fg), `${p.id} avatar fg ${fg}`).toBe(true);
      }
    }
  });

  it('turn into exactly the custom properties that are cleared again', () => {
    for (const p of PALETTES) expect(Object.keys(paletteVars(p)).sort(), p.id).toEqual([...PALETTE_VARS].sort());
  });

  describe.each(PALETTES.map((p) => [p.id, p] as const))('%s contrast', (_id, p) => {
    const t = p.tokens;
    const surfaces = { page: t.page, card: t.card, soft: t.soft } as const;
    // text on a hovered row: the hover tint over each surface
    const hovered = Object.fromEntries(Object.entries(surfaces).map(([k, v]) => [`${k}+hover`, blend(t.hover, v)]));
    const all: Record<string, string> = { ...surfaces, ...hovered };

    it.each(TEXT_ROLES)('%s is 4.5:1 on every surface and under hover', (role) => {
      for (const [name, bg] of Object.entries(all)) {
        expect(contrastRatio(t[role], bg), `${role} on ${name}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it('has readable text on filled buttons', () => {
      expect(contrastRatio(t.onSolid, t.accentSolid)).toBeGreaterThanOrEqual(4.5);
    });

    // accent and danger are also used as text (undo link, errors, headings), also on a hovered row: the text threshold applies
    it('has accent and danger readable as text on every surface and under hover', () => {
      for (const role of ['accent', 'danger'] as const) {
        for (const [name, bg] of Object.entries(all)) {
          expect(contrastRatio(t[role], bg), `${role} on ${name}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    // the outline of a field or a button must be seen against what it sits on (WCAG 1.4.11)
    it('has input outlines (borderStrong) of 3:1 on page, card and soft', () => {
      for (const [name, bg] of Object.entries(surfaces)) {
        expect(contrastRatio(t.borderStrong, bg), `borderStrong on ${name}`).toBeGreaterThanOrEqual(3);
      }
    });

    it('has a focus ring (accent) of 3:1 on every surface and under hover', () => {
      for (const [name, bg] of Object.entries(all)) {
        expect(contrastRatio(t.accent, bg), `accent on ${name}`).toBeGreaterThanOrEqual(3);
      }
    });

    it('has readable letters on every avatar tile', () => {
      t.avatars.forEach(([bg, fg], i) => expect(contrastRatio(fg, bg), `av${i}`).toBeGreaterThanOrEqual(4.5));
    });

    it('is dark or light as it says', () => {
      const dark = contrastRatio(t.page, '#000000') < contrastRatio(t.page, '#ffffff');
      expect(dark, p.id).toBe(p.variant === 'dark');
      expect(colorSchemeFor(p.id)).toBe(p.variant);
    });
  });
});

describe('content script bundle', () => {
  // The palettes are data for our own pages. Whatever swipe.content.ts imports ends up in every web page, so none of
  // its (non-type) imports may reach palettes.ts, color-scheme.ts or apply-theme.ts.
  function reachable(entry: string): Set<string> {
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const source = readFileSync(file, 'utf8');
      for (const m of source.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+'([^']+)'/gms)) {
        const spec = m[1]!;
        const target = spec.startsWith('@/') ? resolve('src', spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(file), spec) : null;
        if (target) visit(`${target}.ts`);
      }
    };
    visit(entry);
    return seen;
  }

  it('does not pull in the palettes', () => {
    const files = [...reachable(resolve('src/entrypoints/swipe.content.ts'))].map((f) => f.replace(/^.*\/src\//, ''));
    expect(files.length).toBeGreaterThan(5);
    for (const banned of ['lib/palettes.ts', 'lib/color-scheme.ts', 'lib/apply-theme.ts']) expect(files).not.toContain(banned);
  });
});

describe('theme preference', () => {
  it('keeps system themes and known palettes, and sends anything else to auto', () => {
    for (const ok of ['auto', 'light', 'dark', ...PALETTES.map((p) => p.id)]) expect(resolveThemePref(ok)).toBe(ok);
    for (const bad of ['gone', '', 'Nord', undefined, null, 5, {}]) expect(resolveThemePref(bad)).toBe('auto');
    expect(findPalette('nord')?.name).toBe('Nord');
    expect(findPalette('__proto__')).toBeUndefined();
    expect(colorSchemeFor('gone')).toBe('light dark');
  });

  function fakeRoot() {
    const props = new Map<string, string>();
    const style = {
      colorScheme: '',
      setProperty: (k: string, v: string) => void props.set(k, v),
      removeProperty: (k: string) => void props.delete(k),
    };
    return { root: { style } as unknown as HTMLElement, props, style };
  }

  it('applies a palette as inline tokens and clears them for the system themes', () => {
    const { root, props, style } = fakeRoot();
    applyTheme('nord', root);
    expect(props.size).toBe(PALETTE_VARS.length);
    expect(props.get('--page')).toBe('#2e3440');
    expect(style.colorScheme).toBe('dark');
    applyTheme('nord-light', root);
    expect(props.get('--page')).toBe('#e5e9f0');
    expect(style.colorScheme).toBe('light');
    applyTheme('auto', root);
    expect(props.size).toBe(0);
    expect(style.colorScheme).toBe('light dark');
    applyTheme('nord', root);
    applyTheme('gone', root);
    expect(props.size).toBe(0);
    expect(style.colorScheme).toBe('light dark');
  });
});
