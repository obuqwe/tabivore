import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import SiteDialog from '../src/entrypoints/newtab/components/SiteDialog.svelte';

const history = vi.hoisted(() => ({
  hasAccess: vi.fn(async () => true),
  requestAccess: vi.fn(async () => true),
  search: vi.fn(async () => [{ url: 'https://github.com/', title: 'GitHub' }]),
}));
const lookup = vi.hoisted(() => vi.fn(async () => 'GitHub — known title'));

vi.mock('../src/lib/history-suggest', () => ({
  hasHistoryAccess: history.hasAccess,
  requestHistoryAccess: history.requestAccess,
  searchHistory: history.search,
}));
vi.mock('../src/lib/site-title', () => ({ lookupSiteTitle: lookup }));
vi.mock('@/lib/site-icons.svelte', () => ({ keptIcon: () => '' }));
vi.mock('../src/lib/error-log', () => ({ logError: vi.fn(async () => {}) }));

let component: ReturnType<typeof mount>;
let originalShowModal: PropertyDescriptor | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  const prototype = HTMLElement.prototype as HTMLElement & { showModal: () => void };
  originalShowModal = Object.getOwnPropertyDescriptor(prototype, 'showModal');
  prototype.showModal = vi.fn(() => {});
});

afterEach(async () => {
  if (component) await unmount(component);
  document.body.replaceChildren();
  const prototype = HTMLElement.prototype as HTMLElement & { showModal?: () => void };
  if (originalShowModal) Object.defineProperty(prototype, 'showModal', originalShowModal);
  else Reflect.deleteProperty(prototype, 'showModal');
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('cancels history suggestions on early blur but keeps looking up the site title', async () => {
  component = mount(SiteDialog, {
    target: document.body,
    props: {
      site: { id: '1', url: '', title: '' },
      isNew: true,
      existing: [],
      onsave: async () => undefined,
      ondelete: () => {},
      oncancel: () => {},
    },
  });
  await tick();
  const field = document.querySelector<HTMLInputElement>('#site-url')!;
  field.value = 'github.com';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();

  field.dispatchEvent(new Event('blur'));
  flushSync();
  await vi.advanceTimersByTimeAsync(120);
  await tick();

  expect(history.search).not.toHaveBeenCalled();
  expect(document.querySelector('[role="option"]')).toBeNull();
  expect(lookup).toHaveBeenCalledWith('https://github.com/');
  expect(document.querySelector<HTMLInputElement>('label input')?.placeholder).toBe('GitHub — known title');
});
