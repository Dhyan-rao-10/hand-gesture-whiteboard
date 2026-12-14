import { describe, expect, test } from 'vitest';
import { LowLightDetector, meanLuma } from './lighting';

const pixels = (r: number, g: number, b: number, n = 4) =>
  Array.from({ length: n }, () => [r, g, b, 255]).flat();

describe('meanLuma', () => {
  test('black, white and grey', () => {
    expect(meanLuma(pixels(0, 0, 0))).toBe(0);
    expect(meanLuma(pixels(255, 255, 255))).toBeCloseTo(255);
    expect(meanLuma(pixels(100, 100, 100))).toBeCloseTo(100);
  });

  test('weights green most, blue least (Rec. 601)', () => {
    expect(meanLuma(pixels(0, 255, 0))).toBeGreaterThan(meanLuma(pixels(255, 0, 0)));
    expect(meanLuma(pixels(255, 0, 0))).toBeGreaterThan(meanLuma(pixels(0, 0, 255)));
  });

  test('empty input is 0', () => {
    expect(meanLuma([])).toBe(0);
  });
});

describe('LowLightDetector', () => {
  test('needs consecutive dark samples to switch on, and bright ones to switch off', () => {
    const d = new LowLightDetector({ enter: 45, exit: 60, samples: 2 });
    expect(d.update(20)).toBe(false);
    expect(d.update(120)).toBe(false); // streak broken
    expect(d.update(20)).toBe(false);
    expect(d.update(20)).toBe(true);
    // Inside the hysteresis band: stays low.
    expect(d.update(50)).toBe(true);
    expect(d.update(55)).toBe(true);
    expect(d.update(80)).toBe(true);
    expect(d.update(80)).toBe(false);
  });

  test('reset returns to normal', () => {
    const d = new LowLightDetector({ enter: 45, exit: 60, samples: 1 });
    d.update(10);
    expect(d.isLow).toBe(true);
    d.reset();
    expect(d.isLow).toBe(false);
  });
});
