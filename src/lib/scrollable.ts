const SCROLLABLE_OVERFLOW = new Set(['auto', 'scroll', 'overlay']);

export function canScrollInDirection(event: Event, towardRight: boolean): boolean {
  const root = document.scrollingElement;
  for (const node of new Set([root, ...event.composedPath()])) {
    if (!(node instanceof Element)) continue;
    const max = node.scrollWidth - node.clientWidth;
    if (max <= 1) continue;
    const style = getComputedStyle(node);
    if (node !== root && !SCROLLABLE_OVERFLOW.has(style.overflowX)) continue;
    const fromLeft = style.direction === 'rtl' ? max + node.scrollLeft : node.scrollLeft;
    if (towardRight ? fromLeft < max - 1 : fromLeft > 1) return true;
  }
  return false;
}
