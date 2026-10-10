/** WCAG 2.x contrast helpers. Colors are '#rgb', '#rrggbb' or 'rgb(a)(r, g, b[, a])' strings. */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const FUNC = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i;

/** The color as 0-255 channels and 0-1 alpha, or null when the text is not a color we know. */
export function parseColor(text: string): Rgba | null {
  const value = text.trim();
  const hex = HEX.exec(value);
  if (hex) {
    const digits = hex[1]!.length === 3 ? [...hex[1]!].map((c) => c + c).join('') : hex[1]!;
    const n = parseInt(digits, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const fn = FUNC.exec(value);
  if (!fn) return null;
  const [r, g, b] = [fn[1], fn[2], fn[3]].map(Number) as [number, number, number];
  const a = fn[4] === undefined ? 1 : Number(fn[4]);
  if ([r, g, b].some((c) => c > 255) || a > 1) return null;
  return { r, g, b, a };
}

export const isHexColor = (text: string): boolean => HEX.test(text);

/** `top` painted over an opaque `base`. */
export function blend(top: string, base: string): string {
  const t = parseColor(top);
  const b = parseColor(base);
  if (!t || !b) throw new Error(`bad color: ${top} / ${base}`);
  const mix = (x: number, y: number) => Math.round(x * t.a + y * (1 - t.a));
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${hex(mix(t.r, b.r))}${hex(mix(t.g, b.g))}${hex(mix(t.b, b.b))}`;
}

/** Relative luminance (WCAG) of an opaque color. */
export function luminance(color: string): number {
  const c = parseColor(color);
  if (!c) throw new Error(`bad color: ${color}`);
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** Contrast ratio of `fg` on `bg`, 1 to 21. A translucent `fg` is first laid over `bg`. */
export function contrastRatio(fg: string, bg: string): number {
  const a = luminance(blend(fg, bg));
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
