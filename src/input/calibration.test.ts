import { describe, expect, test } from 'vitest';
import { ScenarioBuilder } from '../fixtures/scenario';
import { DEFAULT_CAMERA, DEFAULT_POSE, pinchForRatio, synthHand } from '../fixtures/synthHand';
import { ReachCalibrator } from './calibration';
import { roiRect } from './mapping';
import type { HandFrame } from './types';

/**
 * Frames of a hand sweeping around a rectangle in *board* coordinates, as seen through the
 * default region. Calibrating on it should recover a region whose board-space image is that
 * rectangle (shrunk by the safety margin).
 */
function sweep(rect: { x0: number; y0: number; x1: number; y1: number }): HandFrame[] {
  const b = new ScenarioBuilder({ seed: 9 }).at({ x: rect.x0, y: rect.y0 });
  b.setPinch(pinchForRatio(0.8));
  const corners = [
    { x: rect.x1, y: rect.y0 },
    { x: rect.x1, y: rect.y1 },
    { x: rect.x0, y: rect.y1 },
    { x: rect.x0, y: rect.y0 },
  ];
  b.path(corners, 900).path(corners, 900);
  return b.build().frames;
}

describe('ReachCalibrator', () => {
  test('needs enough frames with a hand', () => {
    const c = new ReachCalibrator(0);
    c.add({ t: 0, width: 640, height: 480, hands: [] });
    expect(c.sampleCount).toBe(0);
    expect(c.result(16 / 9)).toBeNull();
  });

  test('reports progress and completion', () => {
    const c = new ReachCalibrator(1000, 5000);
    expect(c.progress(3500)).toBeCloseTo(0.5);
    expect(c.isDone(5999)).toBe(false);
    expect(c.isDone(6000)).toBe(true);
    expect(c.progress(9000)).toBe(1);
  });

  test('a small sweep around the middle gives a smaller region there', () => {
    const c = new ReachCalibrator(0);
    for (const f of sweep({ x0: 600, y0: 300, x1: 1320, y1: 780 })) c.add(f);
    const roi = c.result(16 / 9)!;
    expect(roi).not.toBeNull();
    // The default region is 0.7 of the frame wide; a sweep over ~37% of the board's width
    // should give a region of roughly 0.7 × 0.37 ≈ 0.26, clamped to the 0.3 minimum.
    expect(roi.w).toBeLessThan(0.4);
    expect(roi.cx).toBeCloseTo(0.5, 1);
    expect(roi.cy).toBeCloseTo(0.5, 1);
  });

  test('an off-centre sweep moves the region and keeps it inside the frame', () => {
    const c = new ReachCalibrator(0);
    for (const f of sweep({ x0: 1000, y0: 100, x1: 1900, y1: 700 })) c.add(f);
    const roi = c.result(16 / 9)!;
    expect(roi.cx).toBeGreaterThan(0.5); // user's right (mirrored coordinates)
    expect(roi.cy).toBeLessThan(0.5); // upper half
    const r = roiRect(roi, 4 / 3, 16 / 9);
    expect(r.x0).toBeGreaterThanOrEqual(0);
    expect(r.x1).toBeLessThanOrEqual(1);
  });

  test('a single wild misdetection does not stretch the region', () => {
    const frames = sweep({ x0: 600, y0: 300, x1: 1320, y1: 780 });
    const clean = new ReachCalibrator(0);
    for (const f of frames) clean.add(f);
    const noisy = new ReachCalibrator(0);
    for (const f of frames) noisy.add(f);
    // One frame reporting the hand in the far corner of the image.
    noisy.add({
      t: 0,
      width: 640,
      height: 480,
      hands: [synthHand({ x: 0.02, y: 0.9 }, DEFAULT_POSE, DEFAULT_CAMERA)],
    });
    expect(noisy.result(16 / 9)!.w).toBeCloseTo(clean.result(16 / 9)!.w, 2);
  });
});
