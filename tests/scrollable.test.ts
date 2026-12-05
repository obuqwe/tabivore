import { afterEach, expect, it, vi } from 'vitest';
import { canScrollInDirection } from '../src/lib/scrollable';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['ltr', 0, false, true], ['ltr', 99.5, true, false],
  ['rtl', 0, true, false], ['rtl', -99.5, false, true],
  ['rtl', -50, true, true],
] as const)('checks both physical edges for %s at %s', (direction, scrollLeft, left, right) => {
  class Container { scrollWidth = 200; clientWidth = 100; scrollLeft = scrollLeft; }
  const node = new Container();
  vi.stubGlobal('Element', Container);
  vi.stubGlobal('getComputedStyle', () => ({ direction, overflowX: 'auto' }));
  vi.stubGlobal('document', { scrollingElement: null });
  const wheel = { composedPath: () => [node] } as unknown as Event;
  expect(canScrollInDirection(wheel, false)).toBe(left);
  expect(canScrollInDirection(wheel, true)).toBe(right);
});
