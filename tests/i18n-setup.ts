import en from '../src/locales/en.json';
import es from '../src/locales/es.json';
import fr from '../src/locales/fr.json';
import ja from '../src/locales/ja.json';
import ru from '../src/locales/ru.json';
import zh_CN from '../src/locales/zh_CN.json';
import { setLanguage, setTimeFormat } from '../src/lib/t';

export const catalogs = { en, ru, es, fr, zh_CN, ja } as const;
export type Locale = keyof typeof catalogs;
export const LOCALES = Object.keys(catalogs) as Locale[];

/** Nested catalog -> the flat names Chrome sees ("common.cancel" -> "common_cancel"). */
export function flatten(node: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(node)) {
    const name = prefix ? `${prefix}_${key}` : key;
    if (typeof value === 'string') out[name] = value;
    else Object.assign(out, flatten(value as Record<string, unknown>, name));
  }
  return out;
}

/** Speak `locale` (the language setting), as the extension does once the setting is read. */
export function useLocale(locale: Locale): void {
  setLanguage(locale);
  setTimeFormat('auto');
}
