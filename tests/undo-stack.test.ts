import { describe, expect, it } from 'vitest';
import { pushOffer, shouldArm, UNDO_MAX, wasApplied, withoutOffer } from '../src/lib/undo-stack';

describe('undo offers', () => {
  it('keep the older removals when a newer one comes, up to the limit', () => {
    let list: { id: number }[] = [];
    for (let id = 1; id <= UNDO_MAX + 2; id++) list = pushOffer(list, { id });
    expect(list.map((o) => o.id)).toEqual([3, 4, 5, 6, 7]);
  });

  it('drop one offer by id', () => {
    expect(withoutOffer([{ id: 1 }, { id: 2 }, { id: 3 }], 2).map((o) => o.id)).toEqual([1, 3]);
  });

  it('count a missing result as applied and only an explicit false as not', () => {
    expect(wasApplied(undefined)).toBe(true);
    expect(wasApplied(true)).toBe(true);
    expect(wasApplied(false)).toBe(false);
  });
});

describe('undo timer', () => {
  it('runs only when neither the pointer nor the focus is on the bar, and something is offered', () => {
    expect(shouldArm({ hover: false, focus: false }, 1)).toBe(true);
    expect(shouldArm({ hover: true, focus: false }, 1)).toBe(false);
    expect(shouldArm({ hover: false, focus: true }, 1)).toBe(false);
    expect(shouldArm({ hover: true, focus: true }, 1)).toBe(false);
    expect(shouldArm({ hover: false, focus: false }, 0)).toBe(false);
  });
});
