import type { HandFrame } from '../input/types';
import type { HandSource } from './source';

export interface ReplayOptions {
  onEnd?: () => void;
  /** Injectable clock and scheduler (tests). */
  now?: () => number;
  requestFrame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
}

/**
 * Plays a recorded (or synthetic) landmark session in real time through the same interface
 * as the camera. Frame timestamps keep their original spacing, shifted to the current clock,
 * so the filter and the debounce timers behave exactly as they did when the session was
 * recorded.
 */
export class ReplayHandSource implements HandSource {
  readonly kind = 'replay' as const;
  private handle = 0;
  private running = false;
  private readonly now: () => number;
  private readonly requestFrame: (cb: () => void) => number;
  private readonly cancelFrame: (id: number) => void;

  constructor(
    private readonly frames: readonly HandFrame[],
    private readonly options: ReplayOptions = {},
  ) {
    this.now = options.now ?? (() => performance.now());
    this.requestFrame = options.requestFrame ?? ((cb) => requestAnimationFrame(cb));
    this.cancelFrame = options.cancelFrame ?? ((id) => cancelAnimationFrame(id));
  }

  async start(onFrame: (frame: HandFrame) => void): Promise<void> {
    if (this.frames.length === 0) {
      this.options.onEnd?.();
      return;
    }
    this.running = true;
    const startClock = this.now();
    const t0 = this.frames[0]!.t;
    let next = 0;
    const tick = () => {
      if (!this.running) return;
      const elapsed = this.now() - startClock;
      while (next < this.frames.length && this.frames[next]!.t - t0 <= elapsed) {
        const f = this.frames[next]!;
        const t = startClock + (f.t - t0);
        onFrame({ ...f, t, timing: { frameTime: t } }); // no model runs: no inference time
        next++;
      }
      if (next >= this.frames.length) {
        this.running = false;
        this.options.onEnd?.();
        return;
      }
      this.handle = this.requestFrame(tick);
    };
    this.handle = this.requestFrame(tick);
  }

  stop(): void {
    this.running = false;
    this.cancelFrame(this.handle);
  }
}
