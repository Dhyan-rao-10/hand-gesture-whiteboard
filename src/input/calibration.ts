import { pointerPoint, primaryHand } from './geometry';
import { fitRoi, type Roi } from './mapping';
import type { HandFrame, Vec2 } from './types';

export const CALIBRATION_MS = 5000;
/** At least this many frames with a hand (about 1.5 s at 30 fps) for a usable result. */
export const MIN_CALIBRATION_SAMPLES = 45;

function percentile(sorted: readonly number[], p: number): number {
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))));
  return sorted[i]!;
}

/**
 * Reach calibration: the user sweeps their hand around the edges of where they can comfortably
 * reach, and the region of interest is fitted to that area. The outer 3% of samples on each
 * axis are discarded first, so one misdetected frame can't stretch the region.
 */
export class ReachCalibrator {
  private samples: Vec2[] = [];
  private frameAspect = 4 / 3;

  constructor(
    readonly startedAt: number,
    readonly durationMs = CALIBRATION_MS,
  ) {}

  add(frame: HandFrame): void {
    const hand = primaryHand(frame.hands);
    if (!hand) return;
    const p = pointerPoint(hand);
    this.samples.push({ x: 1 - p.x, y: p.y }); // mirrored, like the region itself
    this.frameAspect = frame.width / frame.height;
  }

  get sampleCount(): number {
    return this.samples.length;
  }

  progress(now: number): number {
    return Math.min(1, Math.max(0, (now - this.startedAt) / this.durationMs));
  }

  isDone(now: number): boolean {
    return now - this.startedAt >= this.durationMs;
  }

  /** The fitted region, or null if the hand wasn't seen enough. */
  result(boardAspect: number): Roi | null {
    if (this.samples.length < MIN_CALIBRATION_SAMPLES) return null;
    const xs = this.samples.map((s) => s.x).sort((a, b) => a - b);
    const ys = this.samples.map((s) => s.y).sort((a, b) => a - b);
    const x0 = percentile(xs, 3);
    const x1 = percentile(xs, 97);
    const y0 = percentile(ys, 3);
    const y1 = percentile(ys, 97);
    const kept = this.samples.filter((s) => s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1);
    return fitRoi(kept, this.frameAspect, boardAspect);
  }
}
