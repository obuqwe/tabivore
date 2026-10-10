import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadSettings = vi.hoisted(() => vi.fn());
vi.mock('../src/lib/storage', () => ({ loadSettings, watchSettings: () => () => {} }));

describe('ensureLocale', () => {
  beforeEach(() => {
    vi.resetModules();
    loadSettings.mockReset();
  });

  it('runs once on success', async () => {
    loadSettings.mockResolvedValue({ language: 'en', timeFormat: 'auto' });
    const { ensureLocale } = await import('../src/lib/locale-prefs');
    await ensureLocale();
    await ensureLocale();
    expect(loadSettings).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed read: the next call tries again', async () => {
    loadSettings.mockRejectedValueOnce(new Error('storage unavailable')).mockResolvedValueOnce({ language: 'en', timeFormat: 'auto' });
    const { ensureLocale } = await import('../src/lib/locale-prefs');
    await expect(ensureLocale()).rejects.toThrow('storage unavailable');
    await expect(ensureLocale()).resolves.toBeUndefined();
    expect(loadSettings).toHaveBeenCalledTimes(2);
  });
});
