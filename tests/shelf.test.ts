import { beforeEach, describe, expect, it } from 'vitest';
import { useLocale } from './i18n-setup';
import {
  addStashedTab,
  clip,
  colorOf,
  countBookmarks,
  describeSaveError,
  domainOf,
  formatBytes,
  formatSavedAt,
  genericErrorMessage,
  isQuotaError,
  quotaMessage,
  hueIndex,
  isStashableUrl,
  letterOf,
  linkTitle,
  looksLikeUrl,
  moveItem,
  normalizeUrl,
  pickIdleTabs,
  isSamePage,
  pickOpenTab,
  pickTabOnPage,
  removeById,
  saveGroup,
  shortTitle,
  suggestFromHistory,
  suggestSites,
  tabsCount,
  type StashedGroup,
  type StashedTab,
} from '../src/lib/shelf';

const tab = (url: string, id = url): StashedTab => ({ id, url, title: url, savedAt: 1 });
const group = (id: string, title = id): StashedGroup => ({ id, title, color: 'red', tabs: [], savedAt: 1 });

describe('shelf helpers', () => {
  // the expectations below are in Russian; other languages are covered in i18n.test.ts
  beforeEach(() => useLocale('ru'));

  it('pluralizes tabs in Russian', () => {
    expect([1, 2, 4, 5, 11, 12, 21, 22, 25, 101, 111].map(tabsCount)).toEqual([
      '1 вкладка', '2 вкладки', '4 вкладки', '5 вкладок', '11 вкладок', '12 вкладок',
      '21 вкладка', '22 вкладки', '25 вкладок', '101 вкладка', '111 вкладок',
    ]);
    expect(tabsCount(0)).toBe('0 вкладок');
  });

  it('normalizes site input into a web address', () => {
    expect(normalizeUrl('github.com')).toBe('https://github.com/');
    expect(normalizeUrl('  http://example.org/a?b=1 ')).toBe('http://example.org/a?b=1');
    expect(normalizeUrl('localhost:3000')).toBe('https://localhost:3000/');
    expect(normalizeUrl('')).toBeUndefined();
    expect(normalizeUrl('hello')).toBeUndefined();
    expect(normalizeUrl('javascript:alert(1)')).toBeUndefined();
    expect(normalizeUrl('chrome://settings')).toBeUndefined();
  });

  it('tells addresses from search queries', () => {
    expect(looksLikeUrl('github.com/foo')).toBe(true);
    expect(looksLikeUrl('https://x.dev')).toBe(true);
    expect(looksLikeUrl('localhost:8080')).toBe(true);
    expect(looksLikeUrl('как заварить чай')).toBe(false);
    expect(looksLikeUrl('node.js tutorial')).toBe(false);
    expect(looksLikeUrl('')).toBe(false);
  });

  it('extracts a readable domain', () => {
    expect(domainOf('https://www.youtube.com/watch?v=1')).toBe('youtube.com');
    expect(domainOf('not a url')).toBe('not a url');
  });

  it('moves items for drag and drop', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    const same = ['a', 'b'];
    expect(moveItem(same, 1, 1)).toBe(same);
    expect(moveItem(same, 5, 0)).toBe(same);
  });

  it('puts the newest stashed tab on top without duplicates', () => {
    const list = addStashedTab([tab('https://a.com', '1'), tab('https://b.com', '2')], tab('https://a.com', '3'));
    expect(list.map((t) => t.id)).toEqual(['3', '2']);
  });

  it('updates a stashed group in place or adds a new one on top', () => {
    const list = [group('1'), group('2')];
    expect(saveGroup(list, group('2', 'renamed')).map((g) => g.title)).toEqual(['1', 'renamed']);
    expect(saveGroup(list, group('3')).map((g) => g.id)).toEqual(['3', '1', '2']);
    expect(removeById(list, '1').map((g) => g.id)).toEqual(['2']);
  });

  it('falls back to grey for unknown group colors', () => {
    expect(colorOf('red')).not.toBe(colorOf('grey'));
    expect(colorOf('nope')).toBe(colorOf('grey'));
  });

  it('picks a fallback letter and a stable palette slot', () => {
    expect(letterOf('GitHub', 'https://github.com')).toBe('G');
    expect(letterOf('  «Почта»', 'https://mail.ru')).toBe('П');
    expect(letterOf('', 'https://www.figma.com')).toBe('F');
    expect(hueIndex('github.com')).toBe(hueIndex('github.com'));
    expect(hueIndex('x', 8)).toBeLessThan(8);
  });

  it('counts bookmarks, not folders', () => {
    const tree = { children: [{ url: 'a' }, { children: [{ url: 'b' }, { url: 'c' }, { children: [] }] }] };
    expect(countBookmarks(tree)).toBe(3);
  });

  it('only stashes web pages', () => {
    expect(isStashableUrl('https://a.com')).toBe(true);
    expect(isStashableUrl('chrome://newtab/')).toBe(false);
    expect(isStashableUrl('chrome-extension://abc/newtab.html')).toBe(false);
    expect(isStashableUrl('about:blank')).toBe(false);
    expect(isStashableUrl(undefined)).toBe(false);
  });

  it('takes the site name out of a page title', () => {
    // the part that matches the domain
    expect(shortTitle('GitHub', 'https://github.com/')).toBe('GitHub');
    expect(shortTitle("GitHub: Let's build from here", 'https://github.com/')).toBe('GitHub');
    expect(shortTitle('Pull requests · org/repo · GitHub', 'https://github.com/org/repo/pulls')).toBe('GitHub');
    expect(shortTitle('How to center a div - Stack Overflow', 'https://stackoverflow.com/q/1')).toBe('Stack Overflow');
    expect(shortTitle('Latest news | BBC News', 'https://www.bbc.co.uk/news')).toBe('BBC News');
    // no match: first part on a front page, last part on an inner page
    expect(shortTitle('Acme Portal: all your tools', 'https://acme.example/')).toBe('Acme Portal');
    expect(shortTitle('Inbox (3) - me@mail.com - Gmail', 'https://mail.google.com/mail/u/0/')).toBe('Gmail');
    // one long part is dropped, the short one is the name
    expect(shortTitle('A really quite long page title that goes on and on - Notion', 'https://notion.so/x')).toBe('Notion');
    // nothing usable: the domain
    expect(shortTitle('A very long title that does not fit a tile', 'https://www.example.org/x')).toBe('example.org');
    expect(shortTitle('', 'https://www.figma.com/files')).toBe('figma.com');
    expect(shortTitle('   ', 'not a url')).toBe('not a url');
  });

  it('suggests frequent sites that are not yet permanent or dismissed', () => {
    const top = [
      { url: 'https://github.com/org/repo', title: 'GitHub' },
      { url: 'https://github.com/other', title: 'GitHub again' },
      { url: 'https://www.figma.com/files', title: 'Figma' },
      { url: 'chrome://extensions', title: 'Extensions' },
      { url: 'https://youtube.com/', title: 'YouTube' },
      { url: 'https://notion.so/', title: 'Notion' },
    ];
    const sites = [{ id: '1', title: 'Figma', url: 'https://figma.com/' }];
    const result = suggestSites(top, sites, ['youtube.com']);
    expect(result.map((s) => s.host)).toEqual(['github.com', 'notion.so']);
    expect(suggestSites(top, [], [], 2).map((s) => s.host)).toEqual(['github.com', 'figma.com']);
    expect(suggestSites([], sites, [])).toEqual([]);
  });

  it('names a stashed link by its text, else by domain and path', () => {
    expect(linkTitle('  Release   notes\n 1.2 ', 'https://a.com/r')).toBe('Release notes 1.2');
    expect(linkTitle(undefined, 'https://www.a.com/blog/post?id=3')).toBe('a.com/blog/post?id=3');
    expect(linkTitle('', 'https://a.com/')).toBe('a.com');
    expect(linkTitle('x'.repeat(200), 'https://a.com/').length).toBe(118);
    expect(linkTitle('', 'not a url')).toBe('not a url');
  });

  it('formats when something was stashed', () => {
    const now = new Date(2026, 9, 4, 18, 30).getTime();
    const at = (y: number, m: number, d: number, h = 9, min = 5) => new Date(y, m, d, h, min).getTime();
    expect(formatSavedAt(at(2026, 9, 4, 14, 5), now)).toBe('сегодня, 14:05');
    expect(formatSavedAt(at(2026, 9, 3, 23, 59), now)).toBe('вчера, 23:59');
    expect(formatSavedAt(at(2026, 9, 1), now)).toBe('1 окт');
    expect(formatSavedAt(at(2026, 0, 15), now)).toBe('15 янв');
    expect(formatSavedAt(at(2025, 11, 31), now)).toBe('31 дек 2025');
    // calendar days, not 24-hour spans: 00:10 today vs 23:50 yesterday
    expect(formatSavedAt(new Date(2026, 9, 4, 0, 10).getTime(), new Date(2026, 9, 4, 0, 20).getTime())).toBe('сегодня, 00:10');
    expect(formatSavedAt(new Date(2026, 9, 3, 23, 50).getTime(), new Date(2026, 9, 4, 0, 20).getTime())).toBe('вчера, 23:50');
  });

  it('recognises storage quota errors and explains them', () => {
    expect(isQuotaError(new Error('QUOTA_BYTES quota exceeded'))).toBe(true);
    expect(isQuotaError(new Error('Resource::kQuotaBytes quota exceeded'))).toBe(true);
    expect(isQuotaError('some other failure')).toBe(false);
    expect(describeSaveError(new Error('quota exceeded'))).toBe('Не хватает места в хранилище. Удалите ненужное с полки или снимите лимит в настройках');
    expect(describeSaveError(new Error('boom'))).toBe(genericErrorMessage());
  });

  it('formats byte sizes', () => {
    expect(formatBytes(512)).toBe('512 Б');
    expect(formatBytes(340 * 1024)).toBe('340 КБ');
    expect(formatBytes(1258291)).toBe('1,2 МБ');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10 МБ');
  });

  it('keeps a note and quote when the same page is stashed again', () => {
    const withNote: StashedTab = { ...tab('https://a.com', '1'), note: 'зачем', quote: 'цитата' };
    const again = addStashedTab([withNote], tab('https://a.com', '2'));
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ id: '2', note: 'зачем', quote: 'цитата' });
    const replaced = addStashedTab([withNote], { ...tab('https://a.com', '3'), note: 'новая' });
    expect(replaced[0]).toMatchObject({ note: 'новая', quote: 'цитата' });
    expect('note' in addStashedTab([], tab('https://b.com'))[0]!).toBe(false);
  });

  it('clips user text', () => {
    expect(clip('  hi  ', 10)).toBe('hi');
    expect(clip('   ', 10)).toBeUndefined();
    expect(clip(undefined, 10)).toBeUndefined();
    expect(clip('abcdefghijkl', 5)).toBe('abcd…');
  });

  it('finds the most recent open tab of the same site', () => {
    const tabs = [
      { id: 1, url: 'https://mail.google.com/a', lastAccessed: 10 },
      { id: 2, url: 'https://www.github.com/x', lastAccessed: 5 },
      { id: 3, url: 'https://github.com/y', lastAccessed: 20 },
      { id: 4, url: 'chrome://newtab/', lastAccessed: 99 },
    ];
    expect(pickOpenTab(tabs, 'https://github.com/')?.id).toBe(3);
    expect(pickOpenTab(tabs, 'https://github.com/', 3)?.id).toBe(2);
    expect(pickOpenTab(tabs, 'https://figma.com/')).toBeUndefined();
  });

  it('tells the same page from another page of the same site', () => {
    const yes = (a: string, b: string) => expect(isSamePage(a, b), `${a} = ${b}`).toBe(true);
    const no = (a: string, b: string) => expect(isSamePage(a, b), `${a} ≠ ${b}`).toBe(false);
    yes('https://youtube.com/', 'https://www.youtube.com/');
    yes('https://youtube.com', 'https://youtube.com/#shorts');
    yes('https://github.com/org/repo', 'https://github.com/org/repo/');
    yes('http://example.com/a', 'https://example.com/a');
    yes('https://mail.google.com/mail/u/0/#inbox', 'https://mail.google.com/mail/u/0/#inbox/abc');
    yes('https://example.com/a', 'https://example.com/a?utm_source=news&utm_medium=email&fbclid=xyz');
    yes('https://youtube.com/watch?v=abc', 'https://www.youtube.com/watch?v=abc&si=share123');
    yes('https://example.com/a?x=1&y=2', 'https://example.com/a?y=2&x=1&gclid=1');
    no('https://example.com/a?x=1', 'https://example.com/a?x=2&utm_source=news');
    no('https://example.com/a', 'https://example.com/a?page=2&utm_source=news');
    no('https://youtube.com/watch?v=abc', 'https://youtube.com/watch?v=def&si=1');
    no('https://youtube.com/', 'https://www.youtube.com/watch?v=abc');
    no('https://youtube.com/', 'https://www.youtube.com/?bp=xyz');
    no('https://github.com/org', 'https://github.com/org/repo');
    no('https://github.com/', 'https://gist.github.com/');
    no('https://localhost:3000/', 'https://localhost:4000/');
    no('https://youtube.com/', 'chrome://newtab/');
    no('https://youtube.com/', 'not a url');
  });

  it('switches only to a tab on exactly that page, the freshest one', () => {
    const tabs = [
      { id: 1, url: 'https://www.youtube.com/watch?v=abc', lastAccessed: 50 },
      { id: 2, url: 'https://www.youtube.com/', lastAccessed: 10 },
      { id: 3, url: 'https://youtube.com/#x', lastAccessed: 30 },
      { id: 4, url: 'https://github.com/', lastAccessed: 99 },
    ];
    expect(pickTabOnPage(tabs, 'https://youtube.com/')?.id).toBe(3);
    expect(pickTabOnPage(tabs, 'https://youtube.com/', 3)?.id).toBe(2);
    expect(pickTabOnPage([tabs[0]!], 'https://youtube.com/')).toBeUndefined(); // only a video is open: open the home page anew
  });

  it('picks only tabs that auto-archive may put away', () => {
    const hour = 3_600_000;
    const now = 100 * hour;
    const base = { active: false, pinned: false, audible: false, groupId: -1, lastAccessed: now - 13 * hour };
    const tabs = [
      { ...base, id: 1, url: 'https://idle.com/' },
      { ...base, id: 2, url: 'https://fresh.com/', lastAccessed: now - hour },
      { ...base, id: 3, url: 'https://active.com/', active: true },
      { ...base, id: 4, url: 'https://pinned.com/', pinned: true },
      { ...base, id: 5, url: 'https://music.com/', audible: true },
      { ...base, id: 6, url: 'https://grouped.com/', groupId: 7 },
      { ...base, id: 7, url: 'chrome://settings/' },
      { ...base, id: 8, url: 'https://unknown.com/', lastAccessed: undefined },
      { ...base, id: 9, url: 'https://exactly.com/', lastAccessed: now - 12 * hour },
    ];
    expect(pickIdleTabs(tabs, now, 12 * hour).map((t) => t.id)).toEqual([1, 9]);
  });

  it('groups history by site, most visited first, skipping permanent sites', () => {
    const items = [
      { url: 'https://github.com/org/repo', title: 'org/repo: tools', visitCount: 3 },
      { url: 'https://github.com/', title: 'GitHub', visitCount: 10, typedCount: 2 },
      { url: 'https://gitlab.com/x', title: 'GitLab', visitCount: 5 },
      { url: 'https://www.figma.com/files', title: 'Figma', visitCount: 99 },
      { url: 'chrome://history/', title: 'History', visitCount: 50 },
      { url: 'http://git.example.org/a', title: '', visitCount: 1 },
    ];
    const sites = [{ id: '1', title: 'Figma', url: 'https://figma.com/' }];
    const result = suggestFromHistory(items, sites);
    expect(result.map((r) => r.host)).toEqual(['github.com', 'gitlab.com', 'git.example.org']);
    expect(result[0]).toEqual({ host: 'github.com', url: 'https://github.com/', title: 'GitHub' });
    expect(result[2]).toEqual({ host: 'git.example.org', url: 'http://git.example.org/', title: 'git.example.org' });
    expect(suggestFromHistory(items, sites, 1)).toHaveLength(1);
    expect(suggestFromHistory([], sites)).toEqual([]);
  });
});
