import { describe, expect, test } from 'vitest';
import { estimateLag, jitterRms, meanError, percentile, sampleAt, type Sample } from './metrics';

const circle = (t: number) => ({ x: Math.cos(t / 300) * 200, y: Math.sin(t / 300) * 200 });
const series = (f: (t: number) => { x: number; y: number }, from = 0, to = 3000, dt = 33.3) => {
  const out: Sample[] = [];
  for (let t = from; t <= to; t += dt) out.push({ t, p: f(t) });
  return out;
};

describe('metrics', () => {
  test('jitter of a fixed point is 0; of a ±1 square it is √2', () => {
    expect(
      jitterRms([
        { x: 3, y: 4 },
        { x: 3, y: 4 },
      ]),
    ).toBe(0);
    const sq = [
      { x: 1, y: 1 },
      { x: -1, y: 1 },
      { x: -1, y: -1 },
      { x: 1, y: -1 },
    ];
    expect(jitterRms(sq)).toBeCloseTo(Math.SQRT2);
    expect(jitterRms([])).toBe(0);
  });

  test('sampleAt interpolates and clamps', () => {
    const s: Sample[] = [
      { t: 0, p: { x: 0, y: 0 } },
      { t: 10, p: { x: 10, y: 20 } },
    ];
    expect(sampleAt(s, 5)).toEqual({ x: 5, y: 10 });
    expect(sampleAt(s, -5)).toEqual({ x: 0, y: 0 });
    expect(sampleAt(s, 50)).toEqual({ x: 10, y: 20 });
  });

  test('estimateLag recovers a known delay', () => {
    const truth = series(circle);
    const delayed = series((t) => circle(t - 70), 500);
    expect(estimateLag(delayed, truth)).toBe(70);
    expect(estimateLag(series(circle, 500), truth)).toBe(0);
  });

  test('meanError is the distance at the same instant', () => {
    const truth = series(() => ({ x: 0, y: 0 }));
    const off = series(() => ({ x: 3, y: 4 }));
    expect(meanError(off, truth)).toBeCloseTo(5);
  });

  test('percentile (nearest rank)', () => {
    const v = [5, 1, 4, 2, 3];
    expect(percentile(v, 50)).toBe(3);
    expect(percentile(v, 100)).toBe(5);
    expect(percentile(v, 0)).toBe(1);
    expect(percentile([], 50)).toBeNaN();
  });
});
