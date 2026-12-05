import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyState, ORPHAN, type TabState } from '../src/lib/tab-state';

let sessionData: Record<string, unknown> = {};

beforeEach(() => {
  sessionData = {};
  vi.resetModules();
  vi.stubGlobal('chrome', {
    storage: {
      session: {
        get: vi.fn(async (key: string) => ({ [key]: structuredClone(sessionData[key]) })),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(sessionData, structuredClone(items));
        }),
      },
    },
    tabs: {
      query: vi.fn(async () => []),
      get: vi.fn(async () => undefined),
      sendMessage: vi.fn(async () => {}),
      update: vi.fn(async () => ({})),
      remove: vi.fn(async () => {}),
    },
    windows: {
      update: vi.fn(async () => ({})),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('syncFromTabs', () => {
  it('prunes closed or moved tabs, adopts live openers, and serializes with concurrent tab events', async () => {
    const initial: TabState = {
      ...emptyState(),
      openers: { 10: 1, 99: 1 }, // 99 is gone
      mru: { 1: [99, 10, 20] }, // 20 moved to window 2, 99 is gone
    };
    sessionData.tabState = initial;

    let releaseQuery: ((tabs: unknown[]) => void) | undefined;
    (chrome.tabs.query as ReturnType<typeof vi.fn>).mockImplementationOnce(
      () => new Promise((resolve) => { releaseQuery = resolve; }),
    );

    const { syncFromTabs, onTabCreated } = await import('../src/lib/tabs');
    const syncPromise = syncFromTabs();
    const createPromise = onTabCreated({ id: 30, openerTabId: 10, windowId: 1 } as chrome.tabs.Tab);

    await vi.waitFor(() => expect(releaseQuery).toBeDefined());
    releaseQuery!([
      { id: 1, windowId: 1, active: false },
      { id: 10, windowId: 1, active: true },
      { id: 20, windowId: 2, active: true, openerTabId: 888 }, // 888 is gone -> ORPHAN
    ]);

    await Promise.all([syncPromise, createPromise]);

    const saved = sessionData.tabState as TabState;
    expect(saved.openers).toEqual({ 10: 1, 20: ORPHAN, 30: 10 });
    expect(saved.mru[1]).toEqual([10]);
    expect(saved.mru[2]).toEqual([20]);
  });
});

describe('finishClose', () => {
  it('still closes the tab when the target disappeared, as long as another tab remains in the window', async () => {
    const { finishClose } = await import('../src/lib/tabs');
    (chrome.tabs.update as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('No tab with id: 2'));
    (chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce([{ id: 1, windowId: 1 }, { id: 3, windowId: 1 }]);

    await finishClose({
      tab: { id: 1, windowId: 1 } as chrome.tabs.Tab,
      target: { id: 2, windowId: 1 } as chrome.tabs.Tab,
    });

    expect(chrome.tabs.remove).toHaveBeenCalledWith(1);
  });

  it('refuses to close the last remaining tab in the window when the target disappeared', async () => {
    const { finishClose } = await import('../src/lib/tabs');
    (chrome.tabs.update as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('No tab with id: 2'));
    (chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce([{ id: 1, windowId: 1 }]);

    await finishClose({
      tab: { id: 1, windowId: 1 } as chrome.tabs.Tab,
      target: { id: 2, windowId: 1 } as chrome.tabs.Tab,
    });

    expect(chrome.tabs.remove).not.toHaveBeenCalled();
  });
});
