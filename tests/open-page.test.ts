import { afterEach, describe, expect, it, vi } from 'vitest';
import { openOrSwitch } from '../src/lib/open-page';
import { countByGroup } from '../src/lib/open-tabs';

const click = (extra: Partial<MouseEvent> = {}) => {
  const event = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, preventDefault: vi.fn(), ...extra };
  return event as unknown as MouseEvent & { preventDefault: ReturnType<typeof vi.fn> };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('openOrSwitch', () => {
  it('opens the link in a new tab when the browser refuses the lookup and the page cannot navigate', async () => {
    const create = vi.fn().mockResolvedValue({});
    vi.stubGlobal('chrome', {
      tabs: { getCurrent: vi.fn().mockRejectedValue(new Error('no')), query: vi.fn().mockResolvedValue([]), create },
    });
    const event = click();
    await expect(openOrSwitch(event, 'https://a.test/')).resolves.toBeUndefined();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith({ url: 'https://a.test/' });
  });

  it('switches to the tab that shows the page and closes this one', async () => {
    const update = vi.fn().mockResolvedValue({});
    const remove = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('chrome', {
      tabs: {
        getCurrent: vi.fn().mockResolvedValue({ id: 1 }),
        query: vi.fn().mockResolvedValue([{ id: 7, windowId: 2, url: 'https://a.test/' }]),
        update,
        remove,
      },
      windows: { update: vi.fn().mockRejectedValue(new Error('window gone')) },
    });
    await openOrSwitch(click(), 'https://a.test/');
    expect(update).toHaveBeenCalledWith(7, { active: true });
    expect(remove).toHaveBeenCalledWith(1);
  });

  it('does not touch modified clicks', async () => {
    const event = click({ ctrlKey: true });
    await openOrSwitch(event, 'https://a.test/');
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});

describe('countByGroup', () => {
  it('counts the tabs of each group and skips ungrouped ones', () => {
    const counts = countByGroup([{ groupId: 4 }, { groupId: -1 }, { groupId: 4 }, { groupId: 9 }, {}]);
    expect([...counts]).toEqual([
      [4, 2],
      [9, 1],
    ]);
  });
});

it('opens local files through tabs APIs on primary and modified clicks', async () => {
  const url = 'file:///tmp/report.html';
  const create = vi.fn().mockResolvedValue({});
  const update = vi.fn().mockResolvedValue({});
  vi.stubGlobal('chrome', { tabs: { create, update, query: async () => [], getCurrent: async () => ({ id: 5 }) } });
  await openOrSwitch(click(), url);
  expect(update).toHaveBeenCalledWith(5, { url });
  for (const modifiers of [{ ctrlKey: true }, { button: 1 }, { shiftKey: true }, { metaKey: true }]) {
    const event = click(modifiers);
    await openOrSwitch(event, url);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(create).toHaveBeenLastCalledWith({ url, active: !!event.shiftKey });
  }
});
