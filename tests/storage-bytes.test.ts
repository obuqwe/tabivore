import { afterEach, describe, expect, it, vi } from 'vitest';
import { localBytesInUse } from '../src/lib/storage-bytes';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('localBytesInUse', () => {
  it('excludes siteIcons via getBytesInUse and clamps negative differences to zero', async () => {
    const getBytesInUse = vi.fn(async (key?: string | null): Promise<number> => (key === 'siteIcons' ? 400 : 1000));
    vi.stubGlobal('chrome', { storage: { local: { getBytesInUse } } });

    expect(await localBytesInUse(false)).toBe(1000);
    expect(await localBytesInUse(true)).toBe(600);

    getBytesInUse.mockImplementation(async (key?: string | null) => (key === 'siteIcons' ? 1200 : 1000));
    expect(await localBytesInUse(true)).toBe(0);
  });

  it('falls back to counting keys from get(null) on Firefox and excludes siteIcons', async () => {
    const data = { stashedTabs: [{ id: '1' }], siteIcons: { 'a.com': { icon: 'data:image/png;base64,AAAA', at: 1 } } };
    const get = vi.fn(async () => structuredClone(data));
    vi.stubGlobal('chrome', { storage: { local: { get } } });

    const expectedTotal =
      new Blob(['stashedTabs' + JSON.stringify(data.stashedTabs)]).size
      + new Blob(['siteIcons' + JSON.stringify(data.siteIcons)]).size;
    const expectedWithoutIcons = new Blob(['stashedTabs' + JSON.stringify(data.stashedTabs)]).size;

    expect(await localBytesInUse(false)).toBe(expectedTotal);
    expect(await localBytesInUse(true)).toBe(expectedWithoutIcons);
  });

  it('falls back to get(null) when getBytesInUse rejects', async () => {
    const data = { settings: { enabled: true }, siteIcons: { 'a.com': { icon: 'x', at: 1 } } };
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          getBytesInUse: vi.fn(async () => { throw new Error('not implemented'); }),
          get: vi.fn(async () => structuredClone(data)),
        },
      },
    });
    const expected = new Blob(['settings' + JSON.stringify(data.settings)]).size;
    expect(await localBytesInUse(true)).toBe(expected);
  });
});
