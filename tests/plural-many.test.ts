import { describe, expect, it } from 'vitest';
import { archiveAfterOptions, tabsCount } from '../src/lib/shelf';
import { tn } from '../src/lib/t';
import { useLocale } from './i18n-setup';

describe('plural form "many" (millions)', () => {
  it('Spanish and French say "de" after a million', () => {
    useLocale('es');
    expect(new Intl.PluralRules('es').select(1_000_000)).toBe('many');
    expect(tabsCount(1_000_000)).toBe('1000000 de pestañas');
    expect(tn('hours', 2_000_000)).toBe('2000000 de horas');
    expect(tn('days', 1_000_000)).toBe('1000000 de días');
    expect(tabsCount(3)).toBe('3 pestañas');
    useLocale('fr');
    expect(tabsCount(1_000_000)).toBe('1000000 d’onglets');
    expect(tn('hours', 1_000_000)).toBe('1000000 d’heures');
    expect(tn('days', 1_000_000)).toBe('1000000 de jours');
    expect(tabsCount(2)).toBe('2 onglets');
  });

  it('languages without that form keep "other"', () => {
    useLocale('ja');
    expect(tabsCount(1_000_000)).toBe('1000000 個のタブ');
    useLocale('zh_CN');
    expect(tabsCount(1_000_000)).toBe('1000000 个标签页');
    useLocale('en');
    expect(tabsCount(1_000_000)).toBe('1000000 tabs');
    expect(archiveAfterOptions()).toHaveLength(7);
  });
});
