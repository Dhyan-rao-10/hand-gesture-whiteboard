/**
 * The 1€ filter (Casiez, Roussel & Vogel, CHI 2012): an adaptive low-pass filter.
 *
 * At low speed it uses a low cutoff frequency, which removes jitter while the hand is still.
 * As speed increases the cutoff rises (`minCutoff + beta * speed`), which removes lag during
 * fast motion. https://cristal.univ-lille.fr/~casiez/1euro/
 *
 * This is a 2D variant: the derivative is filtered per axis, but one cutoff is derived from the
 * *vector* speed and applied to both axes, so diagonal motion isn't treated differently from
 * axis-aligned motion.
 */

export interface OneEuroParams {
  /** Cutoff at zero speed, Hz. Lower = less jitter, more lag at rest. */
  minCutoff: number;
  /** Speed coefficient, in Hz per (unit/s). Higher = less lag during fast motion. */
  beta: number;
  /** Cutoff for the derivative estimate, Hz. */
  dCutoff: number;
}

export const DEFAULT_ONE_EURO: OneEuroParams = { minCutoff: 1.2, beta: 0.004, dCutoff: 1.0 };

/** Smoothing factor of a first-order low-pass filter for a cutoff (Hz) and a time step (s). */
export function smoothingFactor(cutoffHz: number, dtSeconds: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSeconds);
}

/** Gaps longer than this (ms) reset the filter instead of smoothing across them. */
const MAX_GAP_MS = 500;

export class OneEuroFilter2D {
  private params: OneEuroParams;
  private last: { x: number; y: number; t: number } | null = null;
  private dx = 0;
  private dy = 0;

  constructor(params: OneEuroParams = DEFAULT_ONE_EURO) {
    this.params = { ...params };
  }

  setParams(params: OneEuroParams): void {
    this.params = { ...params };
  }

  reset(): void {
    this.last = null;
    this.dx = 0;
    this.dy = 0;
  }

  /** Filters a sample taken at time `tMs` (milliseconds). Returns the filtered position. */
  filter(x: number, y: number, tMs: number): { x: number; y: number } {
    const prev = this.last;
    if (!prev || tMs - prev.t > MAX_GAP_MS || !Number.isFinite(x) || !Number.isFinite(y)) {
      this.reset();
      this.last = { x, y, t: tMs };
      return { x, y };
    }
    const dtMs = tMs - prev.t;
    // Duplicate or out-of-order timestamps carry no new timing information.
    if (dtMs <= 0) return { x: prev.x, y: prev.y };

    const dt = dtMs / 1000;
    const { minCutoff, beta, dCutoff } = this.params;

    // 1. Estimate and smooth the derivative.
    const aD = smoothingFactor(dCutoff, dt);
    this.dx = aD * ((x - prev.x) / dt) + (1 - aD) * this.dx;
    this.dy = aD * ((y - prev.y) / dt) + (1 - aD) * this.dy;

    // 2. Speed-adaptive cutoff, then smooth the signal.
    const speed = Math.hypot(this.dx, this.dy);
    const a = smoothingFactor(minCutoff + beta * speed, dt);
    const fx = a * x + (1 - a) * prev.x;
    const fy = a * y + (1 - a) * prev.y;

    this.last = { x: fx, y: fy, t: tMs };
    return { x: fx, y: fy };
  }
}
