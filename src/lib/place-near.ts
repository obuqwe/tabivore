export interface Anchor {
  /** Viewport coordinates of the selection: top of its first line, bottom of its last line. */
  top: number;
  bottom: number;
  left: number;
}

export interface Size {
  width: number;
  height: number;
}

const GAP = 8;
const MARGIN = 8;

/**
 * Where to put a card of `size` next to an anchor, inside a viewport: under it by default, above
 * when there is no room below, always kept on screen. Viewport coordinates.
 */
export function placeNear(anchor: Anchor, size: Size, viewport: Size): { top: number; left: number } {
  const maxLeft = Math.max(MARGIN, viewport.width - size.width - MARGIN);
  const left = Math.min(Math.max(anchor.left, MARGIN), maxLeft);

  const below = anchor.bottom + GAP;
  const above = anchor.top - GAP - size.height;
  const fitsBelow = below + size.height <= viewport.height - MARGIN;
  const fitsAbove = above >= MARGIN;

  if (fitsBelow) return { top: below, left };
  if (fitsAbove) return { top: above, left };
  // No room on either side (a tall selection or a short window): stay on screen, below the middle.
  return { top: Math.max(MARGIN, viewport.height - size.height - MARGIN), left };
}
