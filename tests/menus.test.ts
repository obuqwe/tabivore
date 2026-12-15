import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/group-menu', () => ({ groupChoices: async () => [{ id: 'add-to-group:saved:g1', title: 'Work' }] }));
vi.mock('../src/lib/error-log', () => ({ logError: vi.fn() }));
vi.mock('../src/lib/locale-prefs', () => ({ ensureLocale: async () => {} }));
const syncActionTitle = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../src/lib/action', () => ({ syncActionTitle }));

import { applyPrefs, createMenus } from '../src/lib/menus';

let ids: string[];
let registered: chrome.contextMenus.CreateProperties[];
let session: Record<string, unknown>;
let removeAllCalls: number;

beforeEach(() => {
  ids = [];
  registered = [];
  session = {};
  removeAllCalls = 0;
  syncActionTitle.mockClear();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { lastError: undefined },
    contextMenus: {
      removeAll: async () => {
        removeAllCalls += 1;
        await new Promise((r) => setTimeout(r, 5));
        ids = [];
      },
      create: (props: chrome.contextMenus.CreateProperties & { id: string }, cb: () => void) => {
        if (ids.includes(props.id)) throw new Error(`Cannot create item with duplicate id ${props.id}`);
        registered.push(props);
        ids.push(props.id);
        setTimeout(cb, 1);
        return props.id;
      },
    },
    storage: {
      session: {
        get: async (key: string) => ({ [key]: session[key] }),
        set: async (items: Record<string, unknown>) => void Object.assign(session, items),
      },
    },
  };
});

describe('createMenus', () => {
  it('parallel calls never create a duplicate id', async () => {
    await Promise.all([createMenus(), createMenus(), createMenus()]);
    expect(removeAllCalls).toBe(3);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('stash-tab');
  });
});

describe('applyPrefs', () => {
  const settings = { language: 'ru', timeFormat: 'auto', stashOnIconClick: true } as const;

  it('applies on a worker with no memory of what was shown, then remembers it in storage', async () => {
    await applyPrefs(settings);
    expect(removeAllCalls).toBe(1);
    expect(syncActionTitle).toHaveBeenCalledTimes(1);
    expect(session.shownPrefs).toEqual({ language: 'ru', icon: true });

    await applyPrefs(settings); // nothing changed
    expect(removeAllCalls).toBe(1);
    expect(syncActionTitle).toHaveBeenCalledTimes(1);
  });

  it('follows a change that arrives after the worker was restarted', async () => {
    session.shownPrefs = { language: 'en', icon: true };
    await applyPrefs({ ...settings, language: 'ru' });
    expect(removeAllCalls).toBe(1);

    await applyPrefs({ ...settings, language: 'ru', stashOnIconClick: false });
    expect(removeAllCalls).toBe(1); // only the tooltip changes
    expect(syncActionTitle).toHaveBeenCalledTimes(2);
    expect(session.shownPrefs).toEqual({ language: 'ru', icon: false });
  });
});

it('adds group choices on pages and only requests tab menus where supported', async () => {
  await createMenus();
  const choice = () => registered.find((item) => item.id === 'add-to-group:saved:g1');
  expect(choice()?.contexts).toContain('page');
  expect(choice()?.contexts).not.toContain('tab');
  registered = [];
  Object.assign(chrome.contextMenus, { ContextType: { TAB: 'tab' } });
  await createMenus();
  expect(choice()?.contexts).toContain('tab');
  expect(choice()?.parentId).toBe('add-to-group');
});
