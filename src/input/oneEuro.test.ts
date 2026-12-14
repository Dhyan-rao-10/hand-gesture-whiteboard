import { describe, expect, test } from 'vitest';
import { gaussian, mulberry32 } from '../fixtures/rng';
import { OneEuroFilter2D, smoothingFactor } from './oneEuro';

const DT = 1000 / 30;

function std(values: number[]): number {
  const m = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - m) ** 2, 0) / values.length);
}

describe('smoothingFactor', () => {
  test('is in (0, 1) and grows with cutoff', () => {
    const lo = smoothingFactor(1, 1 / 30);
    const hi = smoothingFactor(10, 1 / 30);
    expect(lo).toBeGreaterThan(0);
    expect(hi).toBeLessThan(1);
    expect(hi).toBeGreaterThan(lo);
  });
});

describe('OneEuroFilter2D', () => {
  test('first sample passes through unchanged', () => {
    const f = new OneEuroFilter2D();
    expect(f.filter(10, 20, 0)).toEqual({ x: 10, y: 20 });
  });

  test('converges to a constant input', () => {
    const f = new OneEuroFilter2D();
    f.filter(0, 0, 0);
    let out = { x: 0, y: 0 };
    for (let i = 1; i <= 120; i++) out = f.filter(100, -50, i * DT);
    expect(out.x).toBeCloseTo(100, 1);
    expect(out.y).toBeCloseTo(-50, 1);
  });

  // A first-order low-pass with smoothing factor a keeps sqrt(a / (2 - a)) of white-noise std:
  // about 1/3 at the default 1.2 Hz cutoff and 30 fps. Assert a conservative 2.5x.
  test('reduces jitter of a stationary noisy signal by more than 2.5x', () => {
    const rand = mulberry32(7);
    const f = new OneEuroFilter2D();
    const raw: number[] = [];
    const filtered: number[] = [];
    for (let i = 0; i < 300; i++) {
      const x = 500 + gaussian(rand) * 4;
      const y = 300 + gaussian(rand) * 4;
      const o = f.filter(x, y, i * DT);
      if (i > 30) {
        raw.push(x);
        filtered.push(o.x);
      }
    }
    expect(std(filtered)).toBeLessThan(std(raw) / 2.5);
  });

  test('lags less at high speed than a fixed low-cutoff filter (beta adapts)', () => {
    const adaptive = new OneEuroFilter2D({ minCutoff: 1, beta: 0.01, dCutoff: 1 });
    const fixed = new OneEuroFilter2D({ minCutoff: 1, beta: 0, dCutoff: 1 });
    let errA = 0;
    let errF = 0;
    for (let i = 0; i < 60; i++) {
      const x = i * 50; // 1500 units/s ramp
      errA = Math.abs(adaptive.filter(x, 0, i * DT).x - x);
      errF = Math.abs(fixed.filter(x, 0, i * DT).x - x);
    }
    expect(errA).toBeLessThan(errF / 2);
  });

  test('ignores duplicate timestamps and resets across long gaps', () => {
    const f = new OneEuroFilter2D();
    f.filter(0, 0, 0);
    const a = f.filter(10, 10, DT);
    expect(f.filter(999, 999, DT)).toEqual(a);
    // After a gap longer than 500 ms the filter restarts at the new sample.
    expect(f.filter(400, 400, 2000)).toEqual({ x: 400, y: 400 });
  });

  test('treats diagonal and axis-aligned motion the same (uses vector speed)', () => {
    const axis = new OneEuroFilter2D();
    const diag = new OneEuroFilter2D();
    let ea = 0;
    let ed = 0;
    for (let i = 0; i < 40; i++) {
      const d = i * 30;
      const a = axis.filter(d, 0, i * DT);
      const g = diag.filter(d / Math.SQRT2, d / Math.SQRT2, i * DT);
      ea = d - a.x;
      ed = d - Math.hypot(g.x, g.y);
    }
    expect(ed).toBeCloseTo(ea, 6);
  });
});
