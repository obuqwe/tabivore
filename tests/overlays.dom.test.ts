import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { showHint, HINT_MS } from '../src/lib/hint-toast';
import { SwipeIndicator } from '../src/lib/indicator';
import { openNoteDialog, closeNoteDialog } from '../src/lib/note-dialog';
import { noteTexts } from '../src/lib/note-texts';
import { playStashed } from '../src/lib/stash-feedback';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('requestAnimationFrame', () => 10);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});
afterEach(() => {
  closeNoteDialog();
  vi.runAllTimers();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('replaces active hints, skips hidden documents and expires without a frame', () => {
  const count = document.documentElement.childElementCount;
  showHint('one');
  showHint('two');
  expect(document.documentElement.childElementCount).toBe(count + 1);
  Object.defineProperty(document, 'visibilityState', { value: 'hidden' });
  showHint('three');
  expect(document.documentElement.childElementCount).toBe(count);
  Object.defineProperty(document, 'visibilityState', { value: 'visible' });
  showHint('four');
  vi.advanceTimersByTime(HINT_MS + 300);
  expect(document.documentElement.childElementCount).toBe(count);
});

it('removes the indicator during snap-back and avoids fragment filters under a base href', () => {
  const shadow = vi.spyOn(Element.prototype, 'attachShadow');
  const base = document.createElement('base');
  base.setAttribute('href', 'https://other.test/');
  document.head.append(base);
  const indicator = new SwipeIndicator();
  try {
    indicator.update(0.5);
    const root = shadow.mock.results.at(-1)!.value as ShadowRoot;
    expect(root.querySelector('g[filter]')?.getAttribute('filter')).toBe('');
    indicator.hide();
    indicator.destroy();
    expect(cancelAnimationFrame).toHaveBeenCalledWith(10);
    expect(root.host.isConnected).toBe(false);
  } finally { base.remove(); shadow.mockRestore(); }
});

it('takes one note submission and ignores repeats and input after close', async () => {
  const shadow = vi.spyOn(Element.prototype, 'attachShadow');
  const onsave = vi.fn(async () => undefined);
  try {
    openNoteDialog({ texts: noteTexts(), quote: '', colorScheme: 'light', onsave });
    const root = shadow.mock.results.at(-1)!.value as ShadowRoot;
    const enter = (repeat: boolean) => {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Enter', ctrlKey: true, repeat });
      root.host.dispatchEvent(event);
      return event;
    };
    expect(enter(true).defaultPrevented).toBe(true);
    expect(onsave).not.toHaveBeenCalled();
    enter(false);
    root.querySelector<HTMLButtonElement>('button.primary')!.click();
    closeNoteDialog();
    enter(false);
    expect(onsave).toHaveBeenCalledOnce();
    await Promise.resolve();
  } finally { shadow.mockRestore(); }
});

it('skips overlays on raw XML without throwing', () => {
  vi.stubGlobal('document', { documentElement: {}, visibilityState: 'visible' });
  const indicator = new SwipeIndicator();
  indicator.update(0.5);
  indicator.complete();
  showHint('hint');
  playStashed();
  openNoteDialog({ texts: noteTexts(), quote: '', colorScheme: 'light', onsave: vi.fn() });
  vi.unstubAllGlobals();
});
