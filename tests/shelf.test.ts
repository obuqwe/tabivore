import { beforeEach, describe, expect, it } from 'vitest';
import { useLocale } from './i18n-setup';
import {
  addStashedTab,
  addAnnotation,
  addNote,
  MAX_ANNOTATIONS,
  removeAnnotation,
  setAnnotationNote,
  clip,
  undoName,
  colorOf,
  countBookmarks,
  describeSaveError,
  domainOf,
  editGroupTab,
  editStashedTab,
  formatBytes,
  formatSavedAt,
  genericErrorMessage,
  groupMatches,
  groupsWithPage,
  highlightParts,
  visibleGroupTabs,
  matchesQuery,
  tabMatches,
  isQuotaError,
  quotaMessage,
  hueIndex,
  isStashableUrl,
  letterOf,
  linkTitle,
  looksLikeUrl,
  moveBefore,
  moveItem,
  normalizeUrl,
  pickIdleTabs,
  isSamePage,
  pickOpenTab,
  pickTabOnPage,
  removeById,
  restoreRemoved,
  saveGroup,
  shortTitle,
  suggestFromHistory,
  suggestSites,
  tabsCount,
  undoMoveBetweenGroupsChecked,
  undoMoveToGroup,
  urlTaken,
  type Site,
  type StashedGroup,
  type StashedTab,
} from '../src/lib/shelf';
import { findDuplicate } from '../src/lib/site-list';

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
    expect(normalizeUrl('localhost:3000')).toBe('http://localhost:3000/'); // local names are not served over TLS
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

  it('moves stashed tabs by id for drag and drop', () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
    const ids = (list: { id: string }[]) => list.map((item) => item.id);
    expect(ids(moveBefore(items, 'a', 'c'))).toEqual(['b', 'c', 'a', 'd']);
    expect(ids(moveBefore(items, 'd', 'a'))).toEqual(['d', 'a', 'b', 'c']);
    expect(ids(moveBefore(items, 'b', 'd'))).toEqual(['a', 'c', 'd', 'b']);
    expect(ids(moveBefore(items, 'c', 'a'))).toEqual(['c', 'a', 'b', 'd']);
    expect(moveBefore(items, 'b', 'b')).toBe(items);
    expect(moveBefore(items, 'x', 'a')).toBe(items);
    expect(moveBefore(items, 'a', 'x')).toBe(items);
    expect(ids(items)).toEqual(['a', 'b', 'c', 'd']);
    const single = [{ id: 'only' }];
    expect(moveBefore(single, 'only', 'only')).toBe(single);
    expect(moveBefore(single, 'only', 'other')).toBe(single);
  });

  it('puts the newest stashed tab on top without duplicates', () => {
    const list = addStashedTab([tab('https://a.com', '1'), tab('https://b.com', '2')], tab('https://a.com', '3'));
    expect(list.map((t) => t.id)).toEqual(['1', '2']);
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
    expect(describeSaveError(new Error('quota exceeded'))).toBe('Не\u00a0хватает места в\u00a0хранилище. Удалите ненужное с\u00a0полки или снимите лимит в\u00a0настройках');
    expect(describeSaveError(new Error('boom'))).toBe(genericErrorMessage());
  });

  it('formats byte sizes', () => {
    expect(formatBytes(512)).toBe('512\u00a0Б');
    expect(formatBytes(340 * 1024)).toBe('340\u00a0КБ');
    expect(formatBytes(1258291)).toBe('1,2\u00a0МБ');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10\u00a0МБ');
  });

  it('keeps annotations when the same page is stashed again', () => {
    const withNote: StashedTab = { ...tab('https://a.com', '1'), annotations: [{ quote: 'цитата', note: 'зачем' }] };
    const again = addStashedTab([withNote], tab('https://a.com', '2'));
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ id: '1', annotations: [{ quote: 'цитата', note: 'зачем' }] });
    expect('annotations' in addStashedTab([], tab('https://b.com'))[0]!).toBe(false);
  });

  it('adds a second quote and note as their own pair instead of replacing the first', () => {
    const one = (id: string, a: { quote?: string; note?: string }) => ({ ...tab('https://a.com', id), annotations: [a] });
    let list = addStashedTab([], one('1', { quote: 'раз', note: 'про раз' }));
    list = addStashedTab(list, one('2', { quote: 'два' }));
    list = addStashedTab(list, one('3', { quote: 'три', note: 'про три' }));
    expect(list).toHaveLength(1);
    expect(list[0]!.annotations).toEqual([{ quote: 'раз', note: 'про раз' }, { quote: 'два' }, { quote: 'три', note: 'про три' }]);
  });

  it('does not repeat a quote that is there; the same quote only gains a missing note', () => {
    expect(addAnnotation([{ quote: 'a', note: 'n' }], { quote: 'a', note: 'n' })).toEqual([{ quote: 'a', note: 'n' }]);
    expect(addAnnotation([{ quote: 'a', note: 'n' }], { quote: 'a' })).toEqual([{ quote: 'a', note: 'n' }]);
    expect(addAnnotation([{ quote: 'a' }], { quote: 'a', note: 'n' })).toEqual([{ quote: 'a', note: 'n' }]);
    expect(addAnnotation([{ quote: 'a', note: 'n' }], { quote: 'a', note: 'other' })).toHaveLength(2);
    expect(addAnnotation([{ note: 'n' }], { note: 'n' })).toEqual([{ note: 'n' }]);
    expect(addAnnotation([{ quote: 'a' }], { note: 'n' })).toEqual([{ quote: 'a' }, { note: 'n' }]);
  });

  it('keeps the newest annotations when there are too many', () => {
    const many = Array.from({ length: MAX_ANNOTATIONS }, (_, i) => ({ quote: `q${i}` }));
    const next = addAnnotation(many, { quote: 'new' });
    expect(next).toHaveLength(MAX_ANNOTATIONS);
    expect(next[0]).toEqual({ quote: 'q1' });
    expect(next.at(-1)).toEqual({ quote: 'new' });
  });

  it('changes, removes and adds notes on one annotation', () => {
    const base: StashedTab = { ...tab('https://a.com', '1'), annotations: [{ quote: 'a', note: 'n' }, { quote: 'b' }] };
    expect(setAnnotationNote(base, 1, ' про b ').annotations).toEqual([{ quote: 'a', note: 'n' }, { quote: 'b', note: 'про b' }]);
    expect(setAnnotationNote(base, 0, '').annotations).toEqual([{ quote: 'a' }, { quote: 'b' }]);
    expect(setAnnotationNote({ ...tab('https://a.com'), annotations: [{ note: 'solo' }] }, 0, '')).not.toHaveProperty('annotations');
    expect(addNote(base, 'свободная').annotations?.at(-1)).toEqual({ note: 'свободная' });
    expect(addNote(base, '  ')).toBe(base);
    expect(removeAnnotation(base, 0).annotations).toEqual([{ quote: 'b' }]);
    expect(removeAnnotation(removeAnnotation(base, 0), 0)).not.toHaveProperty('annotations');
  });

  it('clips user text', () => {
    expect(clip('  hi  ', 10)).toBe('hi');
    expect(clip('   ', 10)).toBeUndefined();
    expect(clip(undefined, 10)).toBeUndefined();
    expect(clip('abcdefghijkl', 5)).toBe('abcd…');
  });

  it('names a removed tab in the undo message: its title, else its address, cut short', () => {
    expect(undoName({ title: '  Read\n  this   page ', url: 'https://a.test/x' })).toBe('Read this page');
    expect(undoName({ title: '', url: 'https://a.test/x' })).toBe('https://a.test/x');
    expect(undoName({ url: 'https://a.test/x' })).toBe('https://a.test/x');
    const long = undoName({ title: 'a'.repeat(60), url: 'https://a.test' });
    expect(long).toBe(`${'a'.repeat(39)}…`);
    expect([...long]).toHaveLength(40);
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
    no('https://app.com/#/inbox', 'https://app.com/#/settings');
    no('https://app.com/#!/a', 'https://app.com/#!/b');
    yes('https://app.com/#/inbox', 'https://app.com/#/inbox');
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
    // the browser started 2 hours ago: nothing has been idle for 12 hours since
    expect(pickIdleTabs(tabs, now, 12 * hour, now - 2 * hour)).toEqual([]);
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

describe('editing links on the shelf', () => {
  const tab = (id: string, url: string, note?: string): StashedTab => ({ id, url, title: id, savedAt: 1, ...(note ? { note } : {}) });

  it('changes address and name of one stashed tab and keeps the rest', () => {
    const list = [tab('a', 'https://a.com/', 'why'), tab('b', 'https://b.com/')];
    const next = editStashedTab(list, 'a', { url: 'https://c.com/', title: 'C' });
    expect(next[0]).toEqual({ id: 'a', url: 'https://c.com/', title: 'C', savedAt: 1, note: 'why' });
    expect(next[1]).toBe(list[1]);
  });

  it('knows when another stashed tab already has the address', () => {
    const list = [tab('a', 'https://a.com/'), tab('b', 'https://b.com/')];
    expect(urlTaken(list, 'a', 'https://b.com/')).toBe(true);
    expect(urlTaken(list, 'a', 'https://a.com/')).toBe(false);
  });

  it('edits a group tab by position, even when the same address is in the group twice', () => {
    const group: StashedGroup = {
      id: 'g', title: 'G', color: 'red', savedAt: 1,
      tabs: [{ url: 'https://x.com/', title: 'X' }, { url: 'https://x.com/', title: 'X' }],
    };
    const next = editGroupTab(group, 1, { url: 'https://y.com/', title: 'Y' });
    expect(next.tabs.map((t) => t.title)).toEqual(['X', 'Y']);
    expect(editGroupTab(group, 5, { url: 'https://y.com/', title: 'Y' })).toBe(group);
  });
});

describe('searching the shelf', () => {
  const stashed = (id: string, title: string, url: string, annotations?: StashedTab['annotations']): StashedTab => ({
    id, title, url, savedAt: 1, ...(annotations ? { annotations } : {}),
  });

  it('matches case-insensitively and needs every term somewhere', () => {
    expect(matchesQuery(['GitHub Pages', 'https://example.com'], 'github')).toBe(true);
    expect(matchesQuery(['GitHub Pages', 'https://example.com'], 'PAGES github')).toBe(true);
    expect(matchesQuery(['GitHub Pages', 'https://example.com'], 'github example')).toBe(true);
    expect(matchesQuery(['GitHub Pages', 'https://example.com'], 'github missing')).toBe(false);
  });

  it('matches everything for an empty or blank query', () => {
    expect(matchesQuery(['x'], '')).toBe(true);
    expect(matchesQuery([], '   ')).toBe(true);
  });

  it('searches a tab by title, address, quotes and notes', () => {
    const tab = stashed('a', 'Article', 'https://site.org/post', [{ quote: 'Lorem ipsum' }, { note: 'check the budget' }]);
    expect(tabMatches(tab, 'article')).toBe(true);
    expect(tabMatches(tab, 'site.org')).toBe(true);
    expect(tabMatches(tab, 'LOREM')).toBe(true);
    expect(tabMatches(tab, 'budget article')).toBe(true);
    expect(tabMatches(tab, 'nothing')).toBe(false);
    expect(tabMatches(stashed('b', 'Plain', 'https://x.com/'), '')).toBe(true);
  });

  it('does not find a tab by a quote that is no longer kept', () => {
    const tab = stashed('a', 'Article', 'https://site.org/post');
    expect(tabMatches(tab, 'lorem')).toBe(false);
  });

  it('searches a group by its title and by the titles and addresses of its tabs', () => {
    const group: StashedGroup = {
      id: 'g', title: 'Research', color: 'blue', savedAt: 1,
      tabs: [{ url: 'https://docs.example.com/guide', title: 'Setup guide' }],
    };
    expect(groupMatches(group, 'research')).toBe(true);
    expect(groupMatches(group, 'setup docs')).toBe(true);
    expect(groupMatches(group, 'research unrelated')).toBe(false);
    expect(groupMatches(group, '')).toBe(true);
  });

  it('finds a group by an address written without its tracking parameters', () => {
    const group: StashedGroup = {
      id: 'g', title: 'News', color: 'red', savedAt: 1,
      tabs: [{ url: 'https://news.example.com/story?utm_source=mail&id=7&fbclid=abc', title: 'Story' }],
    };
    expect(groupMatches(group, 'news.example.com/story?id=7')).toBe(true);
    expect(groupMatches(group, 'id=7')).toBe(true);
  });

  describe('visibleGroupTabs and highlightParts', () => {
    const work: StashedGroup = {
      id: 'w', title: 'Work', color: 'blue', savedAt: 1,
      tabs: [
        { url: 'https://a.example.com/', title: 'First' },
        { url: 'https://b.example.com/plan', title: 'Second' },
        { url: 'https://c.example.com/x?utm_source=mail&id=7', title: 'Third' },
      ],
    };

    it('shows every tab for a blank query, in their order', () => {
      expect(visibleGroupTabs(work, '')).toEqual(work.tabs);
      expect(visibleGroupTabs(work, '   ')).toEqual(work.tabs);
    });

    it('keeps every tab when the query matches the group title', () => {
      expect(visibleGroupTabs(work, 'work')).toEqual(work.tabs);
    });

    it('keeps only the tab a query finds', () => {
      expect(visibleGroupTabs(work, 'first')).toEqual([work.tabs[0]]);
      expect(visibleGroupTabs(work, 'plan')).toEqual([work.tabs[1]]);
    });

    it('keeps the tab found by a mix of group and tab words', () => {
      expect(visibleGroupTabs(work, 'work first')).toEqual([work.tabs[0]]);
      expect(visibleGroupTabs(work, 'work second')).toEqual([work.tabs[1]]);
    });

    it('finds a tab by an address written without its tracking parameters', () => {
      expect(visibleGroupTabs(work, 'c.example.com/x?id=7')).toEqual([work.tabs[2]]);
    });

    it('finds no tab when nothing matches', () => {
      expect(visibleGroupTabs(work, 'nothing')).toEqual([]);
      expect(groupMatches(work, 'nothing')).toBe(false);
    });

    it('does not match a group by terms spread over different tabs', () => {
      expect(groupMatches(work, 'first second')).toBe(false);
    });

    it('wraps every occurrence of the terms, case-insensitively', () => {
      expect(highlightParts('Read the Docs, read again', 'read')).toEqual([
        { text: 'Read', match: true },
        { text: ' the Docs, ', match: false },
        { text: 'read', match: true },
        { text: ' again', match: false },
      ]);
    });

    it('highlights several terms', () => {
      expect(highlightParts('alpha beta gamma', 'gamma alpha')).toEqual([
        { text: 'alpha', match: true },
        { text: ' beta ', match: false },
        { text: 'gamma', match: true },
      ]);
    });

    it('merges overlapping and adjacent matches', () => {
      expect(highlightParts('abcdef', 'abc bcd')).toEqual([
        { text: 'abcd', match: true },
        { text: 'ef', match: false },
      ]);
      expect(highlightParts('abcdef', 'ab cd')).toEqual([
        { text: 'abcd', match: true },
        { text: 'ef', match: false },
      ]);
    });

    it('returns the whole text unhighlighted for a blank query or no match', () => {
      expect(highlightParts('Hello', '')).toEqual([{ text: 'Hello', match: false }]);
      expect(highlightParts('Hello', '   ')).toEqual([{ text: 'Hello', match: false }]);
      expect(highlightParts('Hello', 'xyz')).toEqual([{ text: 'Hello', match: false }]);
    });

    it('treats regex characters in the query literally', () => {
      expect(highlightParts('a.c abc', 'a.c')).toEqual([
        { text: 'a.c', match: true },
        { text: ' abc', match: false },
      ]);
      expect(highlightParts('f(x) fx', '(')).toEqual([
        { text: 'f', match: false },
        { text: '(', match: true },
        { text: 'x) fx', match: false },
      ]);
    });
  });
});

describe('groups holding a stashed page', () => {
  const group = (id: string, urls: string[]): StashedGroup => ({
    id, title: id, color: 'grey', savedAt: 1, tabs: urls.map((url) => ({ url, title: url })),
  });

  it('lists the groups with the same page, ignoring the fragment and tracking parameters', () => {
    const groups = [
      group('a', ['https://site.com/page?utm_source=x']),
      group('b', ['https://site.com/other']),
      group('c', ['https://www.site.com/page#top']),
    ];
    expect(groupsWithPage(groups, 'https://site.com/page').map((g) => g.id)).toEqual(['a', 'c']);
  });

  it('is empty when no group has the page, or only another page of the same site', () => {
    const groups = [group('a', ['https://site.com/other'])];
    expect(groupsWithPage(groups, 'https://site.com/page')).toEqual([]);
    expect(groupsWithPage([], 'https://site.com/page')).toEqual([]);
  });
});

describe('empty target group cleanup on undo & Sites duplicate prevention', () => {
  const mkGroup = (id: string, urls: string[]): StashedGroup => ({
    id, title: id, color: 'grey', savedAt: 1, tabs: urls.map((url) => ({ url, title: url })),
  });

  it('undoMoveToGroup drops the target group when removing its only tab leaves it empty', () => {
    const removed = { item: tab('https://a.test/', 't1'), index: 0 };
    const result = undoMoveToGroup([], [mkGroup('g1', ['https://a.test/'])], 'g1', removed, 0);
    expect(result.applied).toBe(true);
    expect(result.tabs.map((x) => x.id)).toEqual(['t1']);
    expect(result.groups).toEqual([]);
  });

  it('undoMoveBetweenGroupsChecked drops the target group when its last tab returns to the source', () => {
    const moved = { status: 'moved' as const, groups: [], link: { url: 'https://a.test/', title: 'A' }, fromAt: 0, toAt: 0 };
    const result = undoMoveBetweenGroupsChecked(
      [mkGroup('from', ['https://b.test/']), mkGroup('to', ['https://a.test/'])],
      'from',
      'to',
      moved,
    );
    expect(result.applied).toBe(true);
    expect(result.groups.map((g) => g.id)).toEqual(['from']);
    expect(result.groups[0]!.tabs.map((x) => x.url)).toEqual(['https://a.test/', 'https://b.test/']);
  });

  it('Sites undo skips restoring a site whose URL was added under another id meanwhile', () => {
    const removed: Site = { id: 's1', title: 'Example', url: 'https://example.com/' };
    const current: Site[] = [{ id: 's2', title: 'Example 2', url: 'http://www.example.com' }];
    const restored = restoreRemoved(current, [{ item: removed, index: 0 }], (list, item) => !!findDuplicate(list, item.id, item.url));
    expect(restored).toEqual(current);
  });
});
