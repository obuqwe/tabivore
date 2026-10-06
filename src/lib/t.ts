/**
 * Texts live in src/locales/<lang>.json (nested keys, read here as "common.cancel").
 * The language is the user's choice in the settings, or the browser's when set to "auto";
 * English is the fallback for a language we do not have and for a missing text.
 */
import en from '../locales/en.json';
import es from '../locales/es.json';
import fr from '../locales/fr.json';
import ja from '../locales/ja.json';
import ru from '../locales/ru.json';
import zh_CN from '../locales/zh_CN.json';

export type Locale = 'en' | 'ru' | 'es' | 'fr' | 'zh_CN' | 'ja';
export type LanguagePref = 'auto' | Locale;

/** "auto" uses the language's own habit (24-hour in Russian, 12-hour in English). */
export type TimeFormatPref = 'auto' | '24h' | '12h';

/** The languages we have, each named in itself so it can be found whatever language is on. */
export const LANGUAGES: { code: Locale; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Русский' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'zh_CN', name: '简体中文' },
  { code: 'ja', name: '日本語' },
];

function flatten(node: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(node)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out[name] = value;
    else Object.assign(out, flatten(value as Record<string, unknown>, name));
  }
  return out;
}

const CATALOGS: Record<Locale, Record<string, string>> = {
  en: flatten(en),
  ru: flatten(ru),
  es: flatten(es),
  fr: flatten(fr),
  zh_CN: flatten(zh_CN),
  ja: flatten(ja),
};

/** The best language we have for a browser language tag ("es-MX" -> es). Traditional Chinese falls back to English. */
export function detectLocale(browserLanguage: string): Locale {
  const lang = browserLanguage.toLowerCase();
  if (lang.startsWith('ru')) return 'ru';
  if (lang.startsWith('es')) return 'es';
  if (lang.startsWith('fr')) return 'fr';
  if (lang.startsWith('ja')) return 'ja';
  if (lang === 'zh' || /^zh-(cn|sg|hans)(-|$)/.test(lang)) return 'zh_CN'; // zh-Hans-CN too
  return 'en';
}

const browserLanguage = (): string => globalThis.chrome?.i18n?.getUILanguage?.() ?? globalThis.navigator?.language ?? 'en';

let locale: Locale = detectLocale(browserLanguage());

/**
 * Our pages hook in here so every read of the language registers as a dependency of whatever
 * is being rendered, and a language change repaints in place instead of reloading the page.
 */
let track: () => void = () => {};
export const trackLocale = (fn: () => void): void => {
  track = fn;
};

export function setLanguage(pref: LanguagePref): void {
  locale = pref === 'auto' ? detectLocale(browserLanguage()) : pref;
}

/** True for the "Untitled" label of any language, as older versions stored it in a group's title. */
export const isUntitledLabel = (title: string): boolean =>
  Object.values(CATALOGS).some((catalog) => catalog['common.untitled'] === title);

export function currentLocale(): Locale {
  track();
  return locale;
}

let timeFormat: TimeFormatPref = 'auto';

export const setTimeFormat = (pref: TimeFormatPref): void => {
  timeFormat = pref;
};

export function currentTimeFormat(): TimeFormatPref {
  track();
  return timeFormat;
}

/** The current language as a BCP 47 tag, for Intl ("zh-CN"). */
export function uiLanguage(): string {
  track();
  return locale.replace('_', '-');
}

/** Chrome's substitution rules: $1..$9 take the arguments, $$ is a literal dollar. */
export function substitute(message: string, subs: (string | number)[] = []): string {
  return message.replace(/\$(\$|[1-9])/g, (_match, g: string) => (g === '$' ? '$' : String(subs[Number(g) - 1] ?? '')));
}

/** A text by key ("common.cancel"); `$1`, `$2`… in the message are filled from `subs`. */
export function t(key: string, ...subs: (string | number)[]): string {
  track();
  const message = CATALOGS[locale][key] ?? CATALOGS.en[key];
  return message === undefined ? key : substitute(message, subs); // a missing key shows itself, easy to spot
}

/**
 * A text that depends on a count ("tabs" -> plural.tabs.*): the form comes from the language's
 * plural rules (one/few/many/other), falling back to "other". `$1` is the count.
 */
export function tn(group: string, count: number): string {
  track();
  const form = new Intl.PluralRules(uiLanguage()).select(count);
  const catalog = CATALOGS[locale];
  const message =
    catalog[`plural.${group}.${form}`] ?? catalog[`plural.${group}.other`] ?? CATALOGS.en[`plural.${group}.other`];
  return message === undefined ? group : substitute(message, [count]);
}
