import type { PipelineOutput } from '../input/pipeline';
import type { Vec2 } from '../input/types';
import type { TruthFrame } from './scenario';

/** A timestamped 2D sample. */
export interface Sample {
  t: number;
  p: Vec2;
}

/** RMS distance of the points from their centroid: the "shake" of a pointer held still. */
export function jitterRms(points: readonly Vec2[]): number {
  if (points.length === 0) return 0;
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  cx /= points.length;
  cy /= points.length;
  let sum = 0;
  for (const p of points) sum += (p.x - cx) ** 2 + (p.y - cy) ** 2;
  return Math.sqrt(sum / points.length);
}

/** Linear interpolation of a time-sorted sample series at time t (clamped at the ends). */
export function sampleAt(series: readonly Sample[], t: number): Vec2 {
  const n = series.length;
  if (n === 0) return { x: 0, y: 0 };
  if (t <= series[0]!.t) return series[0]!.p;
  if (t >= series[n - 1]!.t) return series[n - 1]!.p;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (series[mid]!.t <= t) lo = mid;
    else hi = mid;
  }
  const a = series[lo]!;
  const b = series[hi]!;
  const u = (t - a.t) / (b.t - a.t || 1);
  return { x: a.p.x + (b.p.x - a.p.x) * u, y: a.p.y + (b.p.y - a.p.y) * u };
}

/**
 * Estimates how far `output` trails `truth` in time: the shift τ (ms) that minimises the mean
 * squared distance between output(t) and truth(t − τ). This is cross-correlation for 2D
 * paths; noise doesn't bias it, so the raw pointer's lag comes out near 0.
 */
export function estimateLag(
  output: readonly Sample[],
  truth: readonly Sample[],
  { maxMs = 300, stepMs = 1 } = {},
): number {
  let best = 0;
  let bestErr = Infinity;
  for (let tau = 0; tau <= maxMs; tau += stepMs) {
    let err = 0;
    for (const s of output) {
      const q = sampleAt(truth, s.t - tau);
      err += (s.p.x - q.x) ** 2 + (s.p.y - q.y) ** 2;
    }
    if (err < bestErr) {
      bestErr = err;
      best = tau;
    }
  }
  return best;
}

/** Mean distance between output and truth at the same instant. */
export function meanError(output: readonly Sample[], truth: readonly Sample[]): number {
  if (output.length === 0) return 0;
  let sum = 0;
  for (const s of output) {
    const q = sampleAt(truth, s.t);
    sum += Math.hypot(s.p.x - q.x, s.p.y - q.y);
  }
  return sum / output.length;
}

/** Pointer series from pipeline outputs (filtered or raw), from `fromMs` on. */
export function pointerSeries(
  outputs: readonly PipelineOutput[],
  which: 'pointer' | 'rawPointer',
  fromMs = 0,
): Sample[] {
  const t0 = outputs[0]?.t ?? 0;
  const out: Sample[] = [];
  for (const o of outputs) {
    const p = o[which];
    if (p && o.t - t0 >= fromMs) out.push({ t: o.t, p });
  }
  return out;
}

export function truthSeries(truth: readonly TruthFrame[]): Sample[] {
  return truth.filter((f) => f.present).map((f) => ({ t: f.t, p: f.point }));
}

/** Percentile (nearest-rank) of a list of numbers. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i]!;
}
