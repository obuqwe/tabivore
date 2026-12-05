import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IconCache } from '../src/lib/site-icons-core';

const state = vi.hoisted(() => ({ cache: {} as IconCache }));

vi.mock('@wxt-dev/storage', () => ({
  storage: {
    defineItem: () => ({
      key: 'local:siteIcons',
      getValue: async () => state.cache,
      setValue: async (next: IconCache) => { state.cache = next; },
    }),
  },
}));
vi.mock('../src/lib/shelf-storage', () => ({
  sitesItem: { getValue: async () => [] },
  stashedGroupsItem: { getValue: async () => [] },
  stashedTabsItem: { getValue: async () => [] },
}));
vi.mock('../src/lib/error-log', () => ({ logError: async () => {} }));

import { rememberTabIcons } from '../src/lib/site-icons';

function streamResponse(chunks: Uint8Array[], contentType = 'image/png', onCancel?: () => void) {
  let index = 0;
  return {
    ok: true,
    headers: new Headers({ 'content-type': contentType }),
    body: {
      getReader: () => ({
        read: async () => {
          if (index >= chunks.length) return { done: true as const, value: undefined };
          return { done: false as const, value: chunks[index++]! };
        },
        cancel: async () => { onCancel?.(); },
      }),
    },
  };
}

class MockFileReader {
  result = '';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((buf) => {
      const b64 = Buffer.from(buf).toString('base64');
      this.result = `data:${blob.type || 'image/png'};base64,${b64}`;
      this.onload?.();
    });
  }
}

beforeEach(() => {
  state.cache = {};
  vi.stubEnv('FIREFOX', 'true');
  vi.stubGlobal('FileReader', MockFileReader);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('rememberTabIcons', () => {
  it('saves valid icons in the batch even when another icon fetch times out or fails', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      if (url.includes('slow.test')) {
        throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      }
      return streamResponse([new Uint8Array([1, 2, 3, 4])]);
    });
    vi.stubGlobal('fetch', fetchMock);

    await rememberTabIcons([
      { url: 'https://slow.test/page', favIconUrl: 'https://slow.test/favicon.ico' },
      { url: 'https://fast.test/page', favIconUrl: 'https://fast.test/favicon.png' },
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(state.cache['slow.test']).toBeUndefined();
    expect(state.cache['fast.test']?.icon).toMatch(/^data:image\/png;base64,/);
  });

  it('cancels and skips responses exceeding the 512 KB cap without blocking other icons', async () => {
    const cancel = vi.fn();
    const bigChunk = new Uint8Array(512 * 1024 + 1);
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('huge.test')) return streamResponse([bigChunk], 'image/png', cancel);
      return streamResponse([new Uint8Array([5, 6, 7, 8])]);
    });
    vi.stubGlobal('fetch', fetchMock);

    await rememberTabIcons([
      { url: 'https://huge.test/page', favIconUrl: 'https://huge.test/huge.png' },
      { url: 'https://ok.test/page', favIconUrl: 'https://ok.test/ok.png' },
    ]);

    expect(cancel).toHaveBeenCalledOnce();
    expect(state.cache['huge.test']).toBeUndefined();
    expect(state.cache['ok.test']?.icon).toMatch(/^data:image\/png;base64,/);
  });
});
