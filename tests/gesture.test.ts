import { describe, expect, it } from 'vitest';
import { DEFAULT_GESTURE_CONFIG, SwipeDetector, type WheelSample } from '../src/lib/gesture';

const cfg = { ...DEFAULT_GESTURE_CONFIG, threshold: 100, gapMs: 150, axisLockPx: 12, axisRatio: 1.5 };

function sample(over: Partial<WheelSample> & { t: number }): WheelSample {
  return { dx: 0, dy: 0, canScrollLeft: false, consumed: false, ...over };
}

/** Feed `count` samples spaced 16ms apart, starting at `t0`. */
function run(d: SwipeDetector, count: number, t0: number, per: Partial<WheelSample>) {
  const out = [];
  for (let i = 0; i < count; i++) out.push(d.feed(sample({ ...per, t: t0 + i * 16 })));
  return out;
}

describe('SwipeDetector', () => {
  it('triggers exactly once on a clean leftward swipe', () => {
    const d = new SwipeDetector(cfg);
    const out = run(d, 20, 0, { dx: -10 });
    expect(out.filter((u) => u.phase === 'triggered')).toHaveLength(1);
    expect(out.find((u) => u.phase === 'triggered')?.progress).toBe(1);
  });

  it('reports growing progress while tracking', () => {
    const d = new SwipeDetector(cfg);
    const out = run(d, 6, 0, { dx: -10 });
    const tracking = out.filter((u) => u.phase === 'tracking');
    expect(tracking.length).toBeGreaterThan(1);
    expect(tracking.at(-1)!.progress).toBeGreaterThan(tracking[0]!.progress);
  });

  it('ignores vertical scrolling', () => {
    const d = new SwipeDetector(cfg);
    const out = run(d, 30, 0, { dy: -20 });
    expect(out.every((u) => u.phase === 'idle')).toBe(true);
  });

  it('ignores diagonal gestures where vertical dominates', () => {
    const d = new SwipeDetector(cfg);
    const out = run(d, 30, 0, { dx: -6, dy: 10 });
    expect(out.every((u) => u.phase === 'idle')).toBe(true);
  });

  it('ignores rightward (forward) swipes', () => {
    const d = new SwipeDetector(cfg);
    const out = run(d, 30, 0, { dx: 10 });
    expect(out.every((u) => u.phase === 'idle')).toBe(true);
  });

  it('cancels when the swipe goes back and the gesture ends', () => {
    const d = new SwipeDetector(cfg);
    run(d, 6, 0, { dx: -10 });
    const back = run(d, 6, 100, { dx: 10 });
    expect(back.at(-1)).toEqual({ phase: 'tracking', progress: 0 });
    run(d, 3, 200, { dx: -10 });
    expect(d.end()).toEqual({ phase: 'cancelled', progress: 0 });
  });

  it('cancels a below-threshold gesture on end()', () => {
    const d = new SwipeDetector(cfg);
    run(d, 4, 0, { dx: -10 });
    expect(d.end().phase).toBe('cancelled');
    expect(d.end().phase).toBe('idle');
  });

  it('ignores the whole gesture when it starts while something can scroll left', () => {
    const d = new SwipeDetector(cfg);
    const first = run(d, 2, 0, { dx: -10, canScrollLeft: true });
    const rest = run(d, 30, 32, { dx: -10, canScrollLeft: false });
    expect([...first, ...rest].every((u) => u.phase === 'idle')).toBe(true);
  });

  it('cancels when something becomes scrollable mid-gesture', () => {
    const d = new SwipeDetector(cfg);
    run(d, 4, 0, { dx: -10 });
    expect(d.feed(sample({ t: 70, dx: -10, canScrollLeft: true })).phase).toBe('cancelled');
    const rest = run(d, 30, 86, { dx: -10 });
    expect(rest.every((u) => u.phase === 'idle')).toBe(true);
  });

  it('ignores gestures the page consumed', () => {
    const d = new SwipeDetector(cfg);
    const out = run(d, 30, 0, { dx: -10, consumed: true });
    expect(out.every((u) => u.phase === 'idle')).toBe(true);
  });

  it('does not re-trigger from inertia, but accepts a new gesture after the gap', () => {
    const d = new SwipeDetector(cfg);
    const first = run(d, 40, 0, { dx: -10 });
    expect(first.filter((u) => u.phase === 'triggered')).toHaveLength(1);
    const second = run(d, 20, 40 * 16 + 400, { dx: -10 });
    expect(second.filter((u) => u.phase === 'triggered')).toHaveLength(1);
  });

  it('does not carry progress across a gap', () => {
    const d = new SwipeDetector(cfg);
    run(d, 6, 0, { dx: -10 });
    const next = d.feed(sample({ t: 1000, dx: -10 }));
    expect(next.phase).toBe('cancelled');
    const follow = run(d, 2, 1016, { dx: -10 });
    expect(follow.at(-1)!.progress).toBeLessThan(0.5);
  });

  it('picks up new threshold via setConfig', () => {
    const d = new SwipeDetector(cfg);
    d.setConfig({ threshold: 40 });
    const out = run(d, 10, 0, { dx: -10 });
    expect(out.some((u) => u.phase === 'triggered')).toBe(true);
  });
});

it.each([{ dx: -2 }, { dy: 20 }])('cancels the visible drop on a sample 160 ms later', (delta) => {
  const detector = new SwipeDetector(cfg);
  expect(detector.feed(sample({ t: 10, dx: -40 })).phase).toBe('tracking');
  expect(detector.feed(sample({ t: 170, ...delta }))).toEqual({ phase: 'cancelled', progress: 0 });
});
