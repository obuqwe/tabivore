import { describe, expect, it } from 'vitest';
import { placeNear } from '../src/lib/place-near';

const viewport = { width: 1000, height: 700 };
const card = { width: 360, height: 200 };

describe('placeNear', () => {
  it('goes under the selection, aligned to its left edge', () => {
    expect(placeNear({ top: 100, bottom: 120, left: 300 }, card, viewport)).toEqual({ top: 128, left: 300 });
  });

  it('flips above when there is no room below', () => {
    expect(placeNear({ top: 600, bottom: 620, left: 300 }, card, viewport)).toEqual({ top: 392, left: 300 });
  });

  it('keeps the card inside the viewport horizontally', () => {
    expect(placeNear({ top: 100, bottom: 120, left: 900 }, card, viewport).left).toBe(632);
    expect(placeNear({ top: 100, bottom: 120, left: -50 }, card, viewport).left).toBe(8);
  });

  it('stays on screen when neither side has room', () => {
    const tall = placeNear({ top: 20, bottom: 690, left: 100 }, card, viewport);
    expect(tall).toEqual({ top: 492, left: 100 });
    const tiny = placeNear({ top: 50, bottom: 70, left: 100 }, card, { width: 1000, height: 150 });
    expect(tiny.top).toBe(8);
  });

  it('fits below exactly up to the margin', () => {
    // 700 - 8 margin = 692 is the lowest allowed bottom edge of the card
    expect(placeNear({ top: 400, bottom: 484, left: 0 }, card, viewport).top).toBe(492);
    expect(placeNear({ top: 400, bottom: 485, left: 0 }, card, viewport).top).toBe(192);
  });
});
