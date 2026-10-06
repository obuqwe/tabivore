import { describe, expect, it } from 'vitest';
import { HEAD_END_R, HEAD_END_X, dropGeometry } from '../src/lib/drop-shape';

describe('dropGeometry', () => {
  it('ends as a detached full-size circle', () => {
    for (const fancy of [true, false]) {
      const g = dropGeometry(1, fancy);
      expect(g.headX).toBeCloseTo(HEAD_END_X);
      expect(g.headR).toBeCloseTo(HEAD_END_R);
      expect(g.anchorRx).toBeCloseTo(0);
      expect(g.anchorRy).toBeCloseTo(0);
    }
  });

  it('pulls the head out while the anchor shrinks', () => {
    let prev = dropGeometry(0, true);
    for (let i = 1; i <= 20; i++) {
      const g = dropGeometry(i / 20, true);
      expect(g.headX).toBeGreaterThanOrEqual(prev.headX);
      expect(g.anchorRx).toBeLessThanOrEqual(prev.anchorRx);
      prev = g;
    }
  });

  it('keeps the plain circle round and clamps out-of-range progress', () => {
    expect(dropGeometry(0.4, false).headR).toBe(HEAD_END_R);
    expect(dropGeometry(5, true)).toEqual(dropGeometry(1, true));
    expect(dropGeometry(-1, true)).toEqual(dropGeometry(0, true));
  });
});
