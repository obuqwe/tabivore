import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blend, contrastRatio } from '../src/lib/contrast';

const root = join(__dirname, '..');
type Mode = 'light' | 'dark';

/** Splits "a, b" at the commas outside parentheses, so rgba(0, 0, 0, 0.1) stays whole. */
function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') depth--;
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  parts.push(text.slice(from).trim());
  return parts;
}

/** The tokens of the first `:root` block of a stylesheet, as { name: { light, dark } }. */
function tokens(file: string): Record<string, Record<Mode, string>> {
  const css = readFileSync(join(root, file), 'utf8');
  const block = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
  const out: Record<string, Record<Mode, string>> = {};
  for (const [, name, raw] of block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
    const value = raw!.trim();
    const inner = /^light-dark\(([\s\S]*)\)$/.exec(value)?.[1];
    const [light, dark] = inner ? splitTop(inner) : [value, value];
    out[name!] = { light: light!, dark: dark! };
  }
  return out;
}

const PAIRS: { page: string; entry: string; surfaces: string[]; hover: boolean; roles: string[] }[] = [
  {
    page: 'new tab',
    entry: 'src/entrypoints/newtab/app.css',
    surfaces: ['page', 'card', 'soft'],
    hover: true,
    roles: ['text', 'secondary', 'muted', 'accent', 'danger', 'accent-solid'],
  },
  // the settings page, and the welcome page, which uses the same stylesheet
  {
    page: 'settings',
    entry: 'src/entrypoints/options/app.css',
    surfaces: ['page', 'card'],
    hover: false,
    // accent-solid is only a fill there (a dark green button), checked below against its own text
    roles: ['text', 'muted', 'accent', 'danger'],
  },
];

describe('default theme contrast', () => {
  for (const mode of ['light', 'dark'] as const) {
    for (const spec of PAIRS) {
      const t = tokens(spec.entry);
      const at = (name: string) => {
        const value = t[name]?.[mode];
        if (!value) throw new Error(`no --${name} in ${spec.entry}`);
        return value;
      };

      it(`${spec.page}, ${mode}: text roles reach 4.5:1 on every surface`, () => {
        for (const surface of spec.surfaces) {
          const base = at(surface);
          const grounds = { [surface]: base, ...(spec.hover ? { [`${surface}+hover`]: blend(at('hover'), base) } : {}) };
          for (const [name, bg] of Object.entries(grounds)) {
            for (const role of spec.roles) {
              expect(contrastRatio(at(role), bg), `${role} on ${name}`).toBeGreaterThanOrEqual(4.5);
            }
          }
        }
      });

      it(`${spec.page}, ${mode}: outlines of fields and buttons reach 3:1 on every surface (WCAG 1.4.11)`, () => {
        for (const surface of spec.surfaces) {
          const base = at(surface);
          expect(contrastRatio(at('border-strong'), base), `border-strong on ${surface}`).toBeGreaterThanOrEqual(3);
        }
      });

      it(`${spec.page}, ${mode}: the focus ring (accent) reaches 3:1 on every surface, also under hover`, () => {
        for (const surface of spec.surfaces) {
          const base = at(surface);
          const grounds = [base, ...(spec.hover ? [blend(at('hover'), base)] : [])];
          for (const bg of grounds) expect(contrastRatio(at('accent'), bg), `accent on ${surface}`).toBeGreaterThanOrEqual(3);
        }
      });

      it(`${spec.page}, ${mode}: filled buttons are readable`, () => {
        expect(contrastRatio(at('on-solid'), at('accent-solid'))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('parses light-dark() pairs, also around rgba()', () => {
    const t = tokens('src/entrypoints/newtab/app.css');
    expect(t['hover']).toEqual({ light: 'rgba(0, 0, 0, 0.05)', dark: 'rgba(255, 255, 255, 0.07)' });
    expect(t['page']!.light).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('welcome page uses the settings stylesheet and keeps one h1 above its section headings', () => {
    const main = readFileSync(join(root, 'src/entrypoints/welcome/main.ts'), 'utf8');
    expect(main).toContain("'../options/app.css'");
    const page = readFileSync(join(root, 'src/entrypoints/welcome/App.svelte'), 'utf8');
    expect(page.match(/<h1\b/g)).toHaveLength(1);
    expect(page).not.toMatch(/<h[3-6]\b/);
    expect(page).not.toMatch(/#[0-9a-f]{3,6}\b/i); // colors come from the tokens
  });
});
