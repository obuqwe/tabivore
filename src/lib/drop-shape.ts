/**
 * Geometry of the "drop" that is pulled out of the left screen edge: an anchor
 * on the edge and a head. A goo filter merges them into a neck that thins and
 * snaps as the swipe progresses. Units are px in a 120x100 box, y centred.
 */

export const HEAD_END_X = 46;
export const HEAD_END_R = 22;
export const MID_Y = 50;

export interface DropGeometry {
  headX: number;
  headR: number;
  anchorRx: number;
  anchorRy: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** `fancy`: pulled drop. Otherwise a plain circle sliding out from behind the edge. */
export function dropGeometry(progress: number, fancy: boolean): DropGeometry {
  const p = clamp01(progress);
  if (!fancy) {
    return { headX: -HEAD_END_R + (HEAD_END_X + HEAD_END_R) * p, headR: HEAD_END_R, anchorRx: 0, anchorRy: 0 };
  }
  const grow = 1 - (1 - clamp01(p / 0.5)) ** 2; // head swells quickly, then keeps its size
  return {
    headX: 2 + (HEAD_END_X - 2) * p ** 0.85,
    headR: HEAD_END_R * (0.45 + 0.55 * grow),
    anchorRx: 17 * (1 - p) ** 0.9,
    anchorRy: 26 * (1 - p) ** 0.7,
  };
}
