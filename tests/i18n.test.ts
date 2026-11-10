import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { archiveAfterOptions, formatBytes, formatFullDate, formatSavedAt, formatTime, tabsCount } from '../src/lib/shelf';
import { LANGUAGES, currentLocale, isUntitledLabel, detectLocale, setLanguage, setTimeFormat, t, tn, uiLanguage } from '../src/lib/t';
import { colorSchemeFor } from '../src/lib/color-scheme';
import { LOCALES, catalogs, flatten, useLocale, type Locale } from './i18n-setup';

const root = join(__dirname, '..');
const flat = Object.fromEntries(LOCALES.map((l) => [l, flatten(catalogs[l])])) as Record<Locale, Record<string, string>>;
const isPlural = (name: string) => name.startsWith('plural_');
const baseKeys = (l: Locale) => Object.keys(flat[l]).filter((k) => !isPlural(k)).sort();
const placeholders = (text: string) => [...new Set(text.match(/\$[1-9]/g) ?? [])].sort();

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'locales' ? [] : sourceFiles(path);
    return /\.(ts|svelte)$/.test(name) ? [path] : [];
  });
}

describe('catalogs', () => {
  it('have the same texts in every language', () => {
    for (const l of LOCALES) expect(baseKeys(l), l).toEqual(baseKeys('en'));
  });

  it('use the same substitutions in every language', () => {
    for (const key of baseKeys('en')) {
      for (const l of LOCALES) expect(placeholders(flat[l][key]!), `${l} ${key}`).toEqual(placeholders(flat.en[key]!));
    }
  });

  it('never leave a text empty or untranslated English in a non-English language by accident', () => {
    for (const l of LOCALES) {
      for (const [key, text] of Object.entries(flat[l])) expect(text.trim(), `${l} ${key}`).not.toBe('');
    }
    // only brand names and symbols may equal the English text (the brand itself is not in the catalogs)
    const same = baseKeys('ru').filter((k) => flat.ru[k] === flat.en[k]);
    expect(same.sort()).toEqual([]);
  });

  it('give every plural group an "other" form and the count as $1', () => {
    for (const l of LOCALES) {
      const groups = new Set(Object.keys(flat[l]).filter(isPlural).map((k) => k.replace(/_[a-z]+$/, '')));
      for (const group of groups) {
        expect(flat[l][`${group}_other`], `${l} ${group}`).toBeTruthy();
        for (const [k, text] of Object.entries(flat[l])) if (k.startsWith(`${group}_`)) expect(text).toContain('$1');
      }
    }
  });

  it('cover every plural form the language needs', () => {
    const needed = (l: Locale) => [...new Set([0, 1, 2, 3, 5, 11, 21, 22, 100].map((n) => new Intl.PluralRules(l.replace('_', '-')).select(n)))];
    for (const l of LOCALES) {
      for (const group of ['plural_tabs', 'plural_hours', 'plural_days']) {
        for (const form of needed(l)) expect(flat[l][`${group}_${form}`] ?? flat[l][`${group}_other`], `${l} ${group} ${form}`).toBeTruthy();
      }
    }
    // Russian needs its own few and many
    expect(flat.ru.plural_tabs_few).not.toBe(flat.ru.plural_tabs_many);
  });
});

describe('texts in the code', () => {
  const files = sourceFiles(join(root, 'src'));
  const used = new Set<string>();
  const missing: string[] = [];

  for (const file of files) {
    const code = readFileSync(file, 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*'([\w.]+)'/g)) {
      used.add(key!.replaceAll('.', '_'));
      if (!(key!.replaceAll('.', '_') in flat.en)) missing.push(`${file.replace(root, '')}: ${key}`);
    }
    for (const [, key] of code.matchAll(/\btn\(\s*'([\w.]+)'/g)) {
      used.add(`plural_${key}`);
      if (!(`plural_${key}_other` in flat.en)) missing.push(`${file.replace(root, '')}: plural ${key}`);
    }
  }
  for (const [, key] of readFileSync(join(root, 'wxt.config.ts'), 'utf8').matchAll(/__MSG_(\w+)__/g)) used.add(key!);

  it('only use texts that exist', () => {
    expect(missing).toEqual([]);
  });

  it('leave no text unused', () => {
    const unused = Object.keys(flat.en).filter((k) => !used.has(k) && ![...used].some((u) => isPlural(k) && k.startsWith(`${u}_`)));
    expect(unused).toEqual([]);
  });
});

describe('t and tn', () => {
  it('fill substitutions, in order', () => {
    useLocale('en');
    expect(t('suggest.add', 'github.com')).toBe('Add to favorite sites: github.com');
    expect(t('stashed.counter', 12, 5000, '⌘↵')).toBe('12 / 5000 · ⌘↵ to save');
  });

  it('show a missing key as itself', () => {
    useLocale('en');
    expect(t('no.such.key')).toBe('no.such.key');
    expect(tn('nothing', 2)).toBe('nothing');
  });
});

describe('every language', () => {
  const cases: Record<Locale, { tabs: Record<number, string>; hours: string[]; days: string[]; bytes: [string, string, string]; today: RegExp; yesterday: RegExp }> = {
    en: { tabs: { 0: '0 tabs', 1: '1 tab', 2: '2 tabs', 21: '21 tabs' }, hours: ['1 hour', '3 hours', '6 hours', '12 hours'], days: ['1 day', '3 days', '7 days'], bytes: ['512 B', '340 KB', '1.2 MB'], today: /^today, \d{1,2}:05 [AP]M$/, yesterday: /^yesterday, / },
    ru: { tabs: { 0: '0 вкладок', 1: '1 вкладка', 2: '2 вкладки', 5: '5 вкладок', 11: '11 вкладок', 21: '21 вкладка', 22: '22 вкладки' }, hours: ['1 час', '3 часа', '6 часов', '12 часов'], days: ['1 день', '3 дня', '7 дней'], bytes: ['512\u00a0Б', '340\u00a0КБ', '1,2\u00a0МБ'], today: /^сегодня, \d{2}:05$/, yesterday: /^вчера, / },
    es: { tabs: { 0: '0 pestañas', 1: '1 pestaña', 2: '2 pestañas' }, hours: ['1 hora', '3 horas', '6 horas', '12 horas'], days: ['1 día', '3 días', '7 días'], bytes: ['512 B', '340 KB', '1,2 MB'], today: /^hoy, \d{1,2}:05/, yesterday: /^ayer, / },
    fr: { tabs: { 0: '0 onglet', 1: '1 onglet', 2: '2 onglets' }, hours: ['1 heure', '3 heures', '6 heures', '12 heures'], days: ['1 jour', '3 jours', '7 jours'], bytes: ['512 o', '340 Ko', '1,2 Mo'], today: /^aujourd.hui, \d{2}:05$/, yesterday: /^hier, / },
    zh_CN: { tabs: { 0: '0 个标签页', 1: '1 个标签页', 2: '2 个标签页', 100: '100 个标签页' }, hours: ['1 小时', '3 小时', '6 小时', '12 小时'], days: ['1 天', '3 天', '7 天'], bytes: ['512 B', '340 KB', '1.2 MB'], today: /^今天 \d{2}:05$/, yesterday: /^昨天 / },
    ja: { tabs: { 0: '0 個のタブ', 1: '1 個のタブ', 2: '2 個のタブ', 100: '100 個のタブ' }, hours: ['1 時間', '3 時間', '6 時間', '12 時間'], days: ['1 日', '3 日', '7 日'], bytes: ['512 B', '340 KB', '1.2 MB'], today: /^今日 \d{2}:05$/, yesterday: /^昨日 / },
  };

  for (const locale of LOCALES) {
    it(`${locale}: counts, sizes and choices read naturally`, () => {
      useLocale(locale);
      const c = cases[locale];
      for (const [n, text] of Object.entries(c.tabs)) expect(tabsCount(Number(n)), `${n}`).toBe(text);
      expect(archiveAfterOptions().map((o) => o.label)).toEqual([...c.hours, ...c.days]);
      expect(archiveAfterOptions().map((o) => o.hours)).toEqual([1, 3, 6, 12, 24, 72, 168]);
      expect([512, 340 * 1024, 1258291].map(formatBytes)).toEqual(c.bytes);
    });

    it(`${locale}: dates say today and yesterday in the language`, () => {
      useLocale(locale);
      const c = cases[locale];
      const now = new Date(2026, 9, 4, 18, 30).getTime();
      expect(formatSavedAt(new Date(2026, 9, 4, 14, 5).getTime(), now)).toMatch(c.today);
      expect(formatSavedAt(new Date(2026, 9, 3, 9, 5).getTime(), now)).toMatch(c.yesterday);
      const older = formatSavedAt(new Date(2026, 8, 1, 9, 5).getTime(), now);
      expect(older).toMatch(/\d/);
      expect(older).not.toMatch(/\d{4}/); // same year: no year
      expect(formatSavedAt(new Date(2025, 11, 31, 9, 5).getTime(), now)).toMatch(/2025/);
    });
  }
});

describe('choosing the language', () => {
  const browser = (language: string) => {
    (globalThis as unknown as { chrome: unknown }).chrome = { i18n: { getUILanguage: () => language } };
  };

  it('maps browser languages to ours, English for the rest', () => {
    for (const [tag, locale] of Object.entries({ ru: 'ru', 'ru-RU': 'ru', es: 'es', 'es-MX': 'es', fr: 'fr', 'fr-CA': 'fr', en: 'en', 'en-GB': 'en', 'zh-CN': 'zh_CN', zh: 'zh_CN', ja: 'ja', 'ja-JP': 'ja', 'zh-Hans': 'zh_CN', 'zh-Hans-CN': 'zh_CN', 'zh-Hans-SG': 'zh_CN', 'zh-SG': 'zh_CN', 'zh-Hant': 'en', 'zh-Hant-TW': 'en', 'zh-TW': 'en', 'zh-HK': 'en', de: 'en', ko: 'en', '': 'en' })) {
      expect(detectLocale(tag), tag).toBe(locale);
    }
  });

  it('"auto" follows the browser, a chosen language wins over it', () => {
    browser('fr-FR');
    setLanguage('auto');
    expect(currentLocale()).toBe('fr');
    expect(t('common.cancel')).toBe('Annuler');
    setLanguage('zh_CN');
    expect(currentLocale()).toBe('zh_CN');
    expect(t('common.cancel')).toBe('取消');
    expect(uiLanguage()).toBe('zh-CN');
    setLanguage('auto');
    expect(currentLocale()).toBe('fr'); // back to the browser's
    browser('de');
    setLanguage('auto');
    expect(currentLocale()).toBe('en');
  });

  it('lists every catalog we ship, each named in itself', () => {
    expect(LANGUAGES.map((l) => l.code).sort()).toEqual([...LOCALES].sort());
    expect(LANGUAGES.map((l) => l.name)).toEqual(['English', 'Русский', 'Español', 'Français', '简体中文', '日本語']);
  });

  it('switches plural forms and dates with the language', () => {
    setLanguage('ru');
    expect(tn('tabs', 3)).toBe('3 вкладки');
    setLanguage('en');
    expect(tn('tabs', 3)).toBe('3 tabs');
  });
});

describe('theme', () => {
  it('maps the choice to a color-scheme', () => {
    expect(colorSchemeFor('auto')).toBe('light dark');
    expect(colorSchemeFor('light')).toBe('light');
    expect(colorSchemeFor('dark')).toBe('dark');
  });
});

describe('time format', () => {
  const at = (h: number, m = 5) => new Date(2026, 9, 4, h, m);

  it('auto leaves it to the language: 24-hour in Russian, 12-hour in English', () => {
    useLocale('ru');
    expect(formatTime(at(14))).toBe('14:05');
    expect(formatTime(at(9))).toBe('09:05');
    useLocale('en');
    expect(formatTime(at(14))).toMatch(/^2:05\s?PM$/);
    expect(formatTime(at(9))).toMatch(/^9:05\s?AM$/);
  });

  it('24-hour is HH:mm in every language, midnight is 00:xx', () => {
    for (const locale of LOCALES) {
      useLocale(locale);
      setTimeFormat('24h');
      expect(formatTime(at(14)), locale).toBe('14:05');
      expect(formatTime(at(9)), locale).toBe('09:05');
      expect(formatTime(at(0, 10)), locale).toBe('00:10');
    }
  });

  it('12-hour shows a day-part marker and 12:xx at midnight and noon', () => {
    setTimeFormat('12h');
    useLocale('en');
    setTimeFormat('12h');
    expect(formatTime(at(14))).toMatch(/^2:05\s?PM$/);
    expect(formatTime(at(0, 10))).toMatch(/^12:10\s?AM$/);
    expect(formatTime(at(12, 0))).toMatch(/^12:00\s?PM$/);
    for (const locale of LOCALES) {
      useLocale(locale);
      setTimeFormat('12h');
      const text = formatTime(at(14));
      expect(text, locale).toMatch(/2:05/);
      expect(text, locale).not.toMatch(/14:05/);
      expect(text, locale).toMatch(/[A-Za-z\u4e00-\u9fff\u3040-\u30ff]/); // PM, 下午, 午後…
    }
  });

  it('applies to "today" and "yesterday" dates and to the tooltip', () => {
    const now = new Date(2026, 9, 4, 18, 30).getTime();
    useLocale('en');
    setTimeFormat('24h');
    expect(formatSavedAt(at(14).getTime(), now)).toBe('today, 14:05');
    setTimeFormat('12h');
    expect(formatSavedAt(at(14).getTime(), now)).toMatch(/^today, 2:05\s?PM$/);
    useLocale('ru');
    setTimeFormat('12h');
    expect(formatSavedAt(at(14).getTime(), now)).toMatch(/^сегодня, 2:05\s?PM$/);
    setTimeFormat('24h');
    expect(formatFullDate(at(14).getTime())).toMatch(/14:05$/);
    useLocale('en');
    setTimeFormat('24h');
    expect(formatFullDate(at(14).getTime())).toMatch(/^Oct 4, 2026, 14:05$/);
  });

  it('a past date has no time of day, whatever the format', () => {
    useLocale('en');
    setTimeFormat('12h');
    expect(formatSavedAt(new Date(2026, 8, 1, 9, 5).getTime(), new Date(2026, 9, 4).getTime())).toBe('Sep 1');
  });
});

describe('untitled label', () => {
  it('recognises the word in every language, and nothing else', () => {
    for (const word of ['Untitled', 'Без названия', 'Sin título', 'Sans titre', '未命名', '無題']) {
      expect(isUntitledLabel(word), word).toBe(true);
    }
    expect(isUntitledLabel('Работа')).toBe(false);
    expect(isUntitledLabel('')).toBe(false);
  });
});

describe('save shortcut hint', () => {
  it('names the key of this computer', async () => {
    const { submitKeyLabel } = await import('../src/lib/platform');
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const withPlatform = (platform: string) =>
      Object.defineProperty(globalThis, 'navigator', { value: { platform }, configurable: true });
    withPlatform('MacIntel');
    expect(submitKeyLabel()).toBe('⌘↵');
    withPlatform('Win32');
    expect(submitKeyLabel()).toBe('Ctrl+↵');
    withPlatform('Linux x86_64');
    expect(submitKeyLabel()).toBe('Ctrl+↵');
    if (original) Object.defineProperty(globalThis, 'navigator', original);
  });

  it('is put into the texts in every language', () => {
    for (const { code } of LANGUAGES) {
      useLocale(code);
      expect(t('note.hint', 'Ctrl+↵'), code).toContain('Ctrl+↵');
      expect(t('stashed.counter', 5, 100, 'Ctrl+↵'), code).toContain('Ctrl+↵');
    }
  });
});
