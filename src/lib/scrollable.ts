const SCROLLABLE_OVERFLOW = new Set(['auto', 'scroll', 'overlay']);

/**
 * True when the document, or a scroll container under the wheel event, can still
 * scroll toward the left edge. Only valid while the event is being dispatched.
 */
export function canScrollLeft(event: Event): boolean {
  const root = document.scrollingElement;
  if (root && root.scrollLeft > 0) return true;

  for (const node of event.composedPath()) {
    if (!(node instanceof Element) || node.scrollLeft <= 0) continue;
    if (SCROLLABLE_OVERFLOW.has(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}
