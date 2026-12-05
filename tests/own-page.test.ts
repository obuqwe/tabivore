import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/storage', () => ({ loadSettings: async () => ({ showShelfOnNewTab: true }) }));
import { findPageTab, isFirstInstall, openOwnPage } from '../src/lib/own-page';
import { shortcutOf, shortcutRows } from '../src/lib/shortcuts';

const page = 'chrome-extension://abc/newtab.html';

describe('findPageTab', () => {
  it('finds the tab already showing the page, ignoring a hash or query', () => {
    const tabs = [{ id: 1, url: 'https://a.com/' }, { id: 2, url: `${page}#x` }];
    expect(findPageTab(tabs, page)?.id).toBe(2);
  });

  it('prefers the most recently used one', () => {
    const tabs = [{ id: 1, url: page, lastAccessed: 5 }, { id: 2, url: page, lastAccessed: 9 }];
    expect(findPageTab(tabs, page)?.id).toBe(2);
  });

  it('does not take another page of the extension or a tab without id', () => {
    expect(findPageTab([{ id: 1, url: 'chrome-extension://abc/welcome.html' }, { url: page }], page)).toBeUndefined();
  });

  it('counts a tab that is still loading', () => {
    expect(findPageTab([{ id: 3, url: '', pendingUrl: page }], page)?.id).toBe(3);
  });
});

describe('isFirstInstall', () => {
  it('is true for an install only', () => {
    expect(isFirstInstall({ reason: 'install' })).toBe(true);
    for (const reason of ['update', 'chrome_update', 'shared_module_update']) expect(isFirstInstall({ reason })).toBe(false);
  });
});

describe('shortcuts', () => {
  const commands = [
    { name: '_execute_action', shortcut: '' },
    { name: 'stash-tab', description: 'Stash', shortcut: '⌥⇧S' },
    { name: 'stash-tab-keep', description: 'Keep' },
    { description: 'nameless' },
  ];
  it('lists our commands, without the built-in ones', () => {
    expect(shortcutRows(commands).map((r) => r.name)).toEqual(['stash-tab', 'stash-tab-keep']);
    expect(shortcutRows(commands)[1]!.shortcut).toBe('');
  });
  it('gives the key of one command or an empty string', () => {
    expect(shortcutOf(commands, 'stash-tab')).toBe('⌥⇧S');
    expect(shortcutOf(commands, 'stash-tab-keep')).toBe('');
    expect(shortcutOf(commands, 'nope')).toBe('');
  });
});

it('reuses Chromium new tabs only in the requested browsing context', async () => {
  const update = vi.fn().mockResolvedValue({});
  const query = async () => [
    { id: 1, url: 'chrome://newtab/', incognito: false },
    { id: 2, url: page, incognito: true, lastAccessed: 200 },
  ];
  vi.stubGlobal('chrome', { runtime: { getURL: () => page }, tabs: { query, update } });
  try {
    await openOwnPage('newtab');
    expect(update).toHaveBeenLastCalledWith(1, { active: true });
    await openOwnPage('newtab', true);
    expect(update).toHaveBeenLastCalledWith(2, { active: true });
    expect(findPageTab([{ id: 1, url: 'chrome://newtab/' }], page, false)).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
