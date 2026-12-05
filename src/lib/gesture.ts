/**
 * Pure state machine that turns a stream of wheel samples into a
 * "swipe back past the left edge" gesture. No DOM access, so it is unit-tested.
 */

export interface GestureConfig {
  /** Accumulated leftward deltaX (px) needed to trigger. */
  threshold: number;
  /** Silence (ms) that ends a gesture. Must outlast trackpad inertia ticks. */
  gapMs: number;
  /** Total |dx|+|dy| (px) seen before the gesture axis is decided. */
  axisLockPx: number;
  /** Horizontal travel must exceed vertical travel by this factor. */
  axisRatio: number;
}

export const DEFAULT_GESTURE_CONFIG: GestureConfig = {
  threshold: 180,
  gapMs: 150,
  axisLockPx: 12,
  axisRatio: 1.5,
};

export interface WheelSample {
  /** Horizontal delta; negative means "toward the left edge" (swipe back). */
  dx: number;
  dy: number;
  /** Event timestamp in ms. */
  t: number;
  /** Something under the pointer (or the document) can still scroll left. */
  canScrollLeft: boolean;
  /** The page called preventDefault() on this wheel event. */
  consumed: boolean;
}

export type GesturePhase = 'idle' | 'tracking' | 'triggered' | 'cancelled';

export interface GestureUpdate {
  phase: GesturePhase;
  /** 0..1 */
  progress: number;
}

type Mode = 'fresh' | 'deciding' | 'tracking' | 'ignored' | 'done';

const IDLE: GestureUpdate = { phase: 'idle', progress: 0 };

export class SwipeDetector {
  private mode: Mode = 'fresh';
  private lastT = 0;
  private sumX = 0;
  private sumY = 0;
  private acc = 0;

  constructor(private config: GestureConfig = DEFAULT_GESTURE_CONFIG) {}

  setConfig(patch: Partial<GestureConfig>): void {
    this.config = { ...this.config, ...patch };
  }

  /** Feed one wheel sample. A gap longer than `gapMs` starts a new gesture. */
  feed(sample: WheelSample): GestureUpdate {
    const expired = sample.t - this.lastT > this.config.gapMs;
    const idle = expired && this.mode === 'tracking' ? { phase: 'cancelled' as const, progress: 0 } : IDLE;
    if (expired) {
      this.reset();
    }
    this.lastT = sample.t;

    if (this.mode === 'fresh') {
      this.mode = sample.canScrollLeft ? 'ignored' : 'deciding';
    }
    if (this.mode === 'ignored' || this.mode === 'done') return idle;

    // Once something could scroll left, or the page ate the event, the whole
    // gesture is not ours: scroll latching would keep feeding that element.
    if (sample.canScrollLeft || sample.consumed) {
      const wasTracking = this.mode === 'tracking';
      this.mode = 'ignored';
      return wasTracking ? { phase: 'cancelled', progress: 0 } : idle;
    }

    this.acc = Math.max(0, this.acc - sample.dx);

    if (this.mode === 'deciding') {
      this.sumX += Math.abs(sample.dx);
      this.sumY += Math.abs(sample.dy);
      if (this.sumX + this.sumY < this.config.axisLockPx) return idle;
      const horizontal = this.sumX > this.sumY * this.config.axisRatio;
      if (!horizontal || this.acc <= 0) {
        this.mode = 'ignored';
        return idle;
      }
      this.mode = 'tracking';
    }

    const progress = Math.min(1, this.acc / this.config.threshold);
    if (progress >= 1) {
      this.mode = 'done';
      return { phase: 'triggered', progress: 1 };
    }
    return { phase: 'tracking', progress };
  }

  /** Call when no wheel event arrived for `gapMs`. */
  end(): GestureUpdate {
    const wasTracking = this.mode === 'tracking';
    this.reset();
    return wasTracking ? { phase: 'cancelled', progress: 0 } : IDLE;
  }

  private reset(): void {
    this.mode = 'fresh';
    this.sumX = 0;
    this.sumY = 0;
    this.acc = 0;
  }
}
