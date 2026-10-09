import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StashedTab } from '../src/lib/shelf';

const state = vi.hoisted(() => ({ list: [] as unknown[], closeAfterStash: false }));

vi.mock('../src/lib/shelf-storage', () => ({
  stashedTabsItem: { getValue: async () => state.list },
  stashedGroupsItem: {},
  liveGroupsItem: {},
  updateItem: async (_item: unknown, fn: (list: unknown[]) => unknown[]) => {
    state.list = fn(state.list);
  },
}));
vi.mock('../src/lib/storage', () => ({ loadSettings: async () => ({ closeAfterStash: state.closeAfterStash }) }));
vi.mock('../src/lib/locale-prefs', () => ({ ensureLocale: async () => {} }));
vi.mock('../src/lib/action', () => ({ syncActionTitle: async () => {} }));
vi.mock('../src/lib/error-log', () => ({ logError: async () => {} }));
vi.mock('../src/lib/motion', () => ({ closeDelayAfterStash: () => 0 }));

import { stashTab } from '../src/lib/stash';

const remove = vi.fn(async () => {});
const url = 'https://app.example.com/orders/42/items?tab=2#/details/7?x=1';

beforeEach(() => {
  state.list = [];
  state.closeAfterStash = false;
  remove.mockClear();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    action: { setBadgeBackgroundColor: vi.fn(), setBadgeText: vi.fn(), setTitle: vi.fn() },
    tabs: {
      get: async () => ({ id: 5, windowId: 1, url, title: 'Order 42' }),
      query: async () => [{ id: 5 }, { id: 6 }],
      sendMessage: async () => {},
      remove,
    },
  };
});

describe('stashTab', () => {
  it('keeps the #fragment and the dynamic route exactly as the tab shows them', async () => {
    expect((await stashTab(5)).ok).toBe(true);
    expect((state.list as StashedTab[])[0]?.url).toBe(url);
  });

  it('follows the "close after stashing" setting by default', async () => {
    await stashTab(5);
    expect(remove).not.toHaveBeenCalled();
    state.closeAfterStash = true;
    await stashTab(5);
    expect(remove).toHaveBeenCalledWith([5]);
  });

  it('closeTab overrides the setting for one stash, in both directions', async () => {
    state.closeAfterStash = true;
    await stashTab(5, {}, false);
    expect(remove).not.toHaveBeenCalled();
    state.closeAfterStash = false;
    await stashTab(5, {}, true);
    expect(remove).toHaveBeenCalledWith([5]);
  });
});
