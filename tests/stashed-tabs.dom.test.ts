import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { StashedTab } from '../src/lib/shelf';
import StashedTabs from '../src/entrypoints/newtab/components/StashedTabs.svelte';
import ShelfTabs from '../src/entrypoints/newtab/components/ShelfTabs.svelte';

const store = vi.hoisted(() => ({
  tabs: [] as StashedTab[], watch: new Set<(tabs: StashedTab[]) => void>(),
  update: vi.fn(), failure: vi.fn(), remove: vi.fn(),
}));
vi.mock('../src/lib/shelf-storage', () => ({
  stashedTabsItem: { getValue: async () => store.tabs, watch(cb: (tabs: StashedTab[]) => void) {
    store.watch.add(cb);
    return () => store.watch.delete(cb);
  } },
  stashedGroupsItem: { getValue: async () => [], watch: () => () => {} }, updateItem: store.update,
}));
vi.mock('../src/lib/settings.svelte', () => ({ useSetting: () => ({ value: 'standard' }) }));
vi.mock('../src/lib/site-icons.svelte', () => ({ keptIcon: () => '' }));
vi.mock('../src/lib/undo.svelte', () => ({ saveOrNotify: vi.fn(), notifyFailure: store.failure }));
vi.mock('../src/lib/shelf-actions', () => ({ deleteAnnotation: store.remove }));
vi.mock('../src/lib/error-log', () => ({ logError: vi.fn() }));
vi.mock('../src/lib/announce.svelte', () => ({ announce: vi.fn() }));

const tab = (id: string) => ({ id, title: id, url: 'https://' + id + '.test/', savedAt: 1 });
const publish = (tabs: StashedTab[]) => {
  store.tabs = tabs;
  for (const listener of store.watch) listener(tabs);
  flushSync();
};
const button = (action: string, id = 'a') => document.querySelector<HTMLButtonElement>(`[data-shelf-id="${id}"] [data-act="${action}"]`)!;
const type = (input: HTMLTextAreaElement | HTMLInputElement, text: string) => {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
};
let component: ReturnType<typeof mount>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => 'chrome-extension://test' + path } });
  vi.stubGlobal('location', { href: 'chrome-extension://test/newtab.html' });
  store.tabs = [tab('a'), tab('b')];
});
afterEach(async () => { if (component) await unmount(component); vi.unstubAllGlobals(); });

async function editor() {
  component = mount(StashedTabs, { target: document.body });
  await vi.waitFor(() => expect(button('addNote')).toBeTruthy());
  button('addNote').click();
  flushSync();
  type(document.querySelector('textarea')!, 'draft');
}

it('keeps an externally deleted card draft outside the card so it can be copied', async () => {
  await editor();
  publish([tab('b')]);
  expect(store.failure).toHaveBeenCalledOnce();
  const kept = document.querySelector<HTMLTextAreaElement>('.draft-outside textarea');
  expect(kept?.value).toBe('draft');
  expect(kept?.hasAttribute('readonly')).toBe(true);
  expect(kept?.closest('[data-shelf-id]')).toBeNull();

  document.querySelector<HTMLButtonElement>('.draft-outside button')!.click();
  flushSync();
  button('addNote', 'b').click();
  flushSync();
  expect(document.querySelector('[data-shelf-id="b"] textarea')).toBeTruthy();
});

it('keeps the draft outside the card when its annotation is deleted elsewhere', async () => {
  store.tabs[0]!.annotations = [{ note: 'original' }];
  component = mount(StashedTabs, { target: document.body });
  await vi.waitFor(() => expect(document.querySelector('.peek')).toBeTruthy());
  document.querySelector<HTMLButtonElement>('.peek')!.click();
  flushSync();
  button('editNote').click();
  flushSync();
  type(document.querySelector('textarea')!, 'changed elsewhere');
  publish([tab('a'), tab('b')]);
  await vi.waitFor(() => expect(store.failure).toHaveBeenCalledOnce());
  await tick();
  expect(store.failure).toHaveBeenCalledOnce();
  const kept = document.querySelector<HTMLTextAreaElement>('.draft-outside textarea');
  expect(kept?.value).toBe('changed elsewhere');
  expect(kept?.closest('[data-shelf-id]')).toBeNull();

  document.querySelector<HTMLButtonElement>('.draft-outside button')!.click();
  flushSync();
  button('addNote', 'b').click();
  flushSync();
  expect(document.querySelector('[data-shelf-id="b"] textarea')).toBeTruthy();
});

it('submits one new note while the storage lock is busy', async () => {
  await editor();
  let finish!: () => void;
  store.update.mockImplementationOnce((_item, transform) => new Promise<void>((resolve) => {
    finish = () => { publish(transform(store.tabs)); resolve(); };
  }));
  const save = document.querySelector<HTMLButtonElement>('.editor .primary')!;
  save.click();
  save.click();
  expect(store.update).toHaveBeenCalledOnce();
  finish();
  await tick();
  expect(store.tabs[0]!.annotations).toEqual([{ note: 'draft' }]);
});

it('keeps text added while a slow note write is still running', async () => {
  await editor();
  let finish!: () => void;
  store.update.mockImplementationOnce((_item, transform) => new Promise<void>((resolve) => {
    finish = () => { publish(transform(store.tabs)); resolve(); };
  }));
  const save = document.querySelector<HTMLButtonElement>('.editor .primary')!;
  const input = document.querySelector<HTMLTextAreaElement>('.editor textarea')!;
  save.click();
  flushSync();

  type(input, 'draft with a later addition');
  finish();
  await tick();
  flushSync();

  expect(document.querySelector<HTMLTextAreaElement>('[data-shelf-id="a"] .editor textarea')?.value)
    .toBe('draft with a later addition');
  store.update.mockImplementationOnce(async (_item, transform) => publish(transform(store.tabs)));
  document.querySelector<HTMLButtonElement>('.editor .primary')!.click();
  await tick();
  expect(store.tabs[0]!.annotations).toEqual([{ note: 'draft with a later addition' }]);
});

it('keeps the draft if its card disappears during a slow note write', async () => {
  await editor();
  let finish!: () => void;
  store.update.mockImplementationOnce((_item, transform) => new Promise<void>((resolve) => {
    finish = () => {
      publish(transform([tab('b')]));
      resolve();
    };
  }));
  document.querySelector<HTMLButtonElement>('.editor .primary')!.click();
  publish([tab('b')]);
  finish();
  await tick();
  flushSync();

  expect(document.querySelector<HTMLTextAreaElement>('.draft-outside textarea')?.value).toBe('draft');
  expect(store.failure).toHaveBeenCalledOnce();
});

it('uses the rendered annotation for deletion and keeps its editor after a failed delete', async () => {
  store.tabs[0]!.annotations = [{ note: 'original' }];
  component = mount(StashedTabs, { target: document.body });
  await vi.waitFor(() => expect(document.querySelector('.peek')).toBeTruthy());
  document.querySelector<HTMLButtonElement>('.peek')!.click();
  flushSync();
  button('editNote').click();
  flushSync();
  store.remove.mockResolvedValueOnce(false);
  button('removeAnnotation').click();
  await tick();
  expect(store.remove).toHaveBeenCalledWith('a', 0, { note: 'original' });
  expect(document.querySelector('textarea')?.value).toBe('original');
});

it('clears the hidden search after the last tab disappears', async () => {
  component = mount(ShelfTabs, { target: document.body });
  await vi.waitFor(() => expect(document.querySelector('input')).toBeTruthy());
  type(document.querySelector('input')!, 'non-matching');
  publish([]);
  publish([tab('b')]);
  expect(document.querySelector('input')?.value).toBe('');
  expect(button('open', 'b')).toBeTruthy();
});
