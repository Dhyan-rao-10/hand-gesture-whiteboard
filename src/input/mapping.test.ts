import { describe, expect, test } from 'vitest';
import {
  boardToCamera,
  cameraToBoard,
  clampToBoard,
  DEFAULT_ROI,
  fitRoi,
  roiRect,
  type Mapping,
} from './mapping';

const board = { width: 1920, height: 1080 };
const m43: Mapping = { frameAspect: 4 / 3, board, roi: DEFAULT_ROI };
const m169: Mapping = { frameAspect: 16 / 9, board, roi: DEFAULT_ROI };

describe('roiRect', () => {
  test('has the board aspect ratio in camera pixels (uniform scaling, no stretch)', () => {
    for (const frameAspect of [4 / 3, 16 / 9, 1]) {
      const r = roiRect(DEFAULT_ROI, frameAspect, 16 / 9);
      const pixelAspect = ((r.x1 - r.x0) * frameAspect) / (r.y1 - r.y0);
      expect(pixelAspect).toBeCloseTo(16 / 9, 9);
    }
  });

  test('stays inside the frame even when asked for too much', () => {
    const r = roiRect({ cx: 0.95, cy: 0.05, w: 1 }, 16 / 9, 16 / 9);
    expect(r.x0).toBeGreaterThanOrEqual(0);
    expect(r.y0).toBeGreaterThanOrEqual(0);
    expect(r.x1).toBeLessThanOrEqual(1);
    expect(r.y1).toBeLessThanOrEqual(1);
  });
});

describe('cameraToBoard', () => {
  test('maps the region centre to the board centre', () => {
    const p = cameraToBoard({ x: 0.5, y: 0.5 }, m43);
    expect(p.x).toBeCloseTo(960, 9);
    expect(p.y).toBeCloseTo(540, 9);
  });

  test('mirrors x for the selfie view', () => {
    // A hand on the right of the raw camera image is on the user's left.
    expect(cameraToBoard({ x: 0.7, y: 0.5 }, m43).x).toBeLessThan(960);
  });

  test('maps the region corners exactly onto the board corners', () => {
    const r = roiRect(DEFAULT_ROI, 4 / 3, 16 / 9);
    const tl = cameraToBoard({ x: 1 - r.x0, y: r.y0 }, m43);
    const br = cameraToBoard({ x: 1 - r.x1, y: r.y1 }, m43);
    expect(tl.x).toBeCloseTo(0, 9);
    expect(tl.y).toBeCloseTo(0, 9);
    expect(br.x).toBeCloseTo(1920, 9);
    expect(br.y).toBeCloseTo(1080, 9);
  });

  test('scales x and y equally per camera pixel', () => {
    const W = 640;
    const H = 480;
    const a = cameraToBoard({ x: 0.5, y: 0.5 }, m43);
    const right = cameraToBoard({ x: 0.5 - 10 / W, y: 0.5 }, m43);
    const down = cameraToBoard({ x: 0.5, y: 0.5 + 10 / H }, m43);
    expect(right.x - a.x).toBeCloseTo(down.y - a.y, 9);
  });

  test.each([
    ['4:3', m43],
    ['16:9', m169],
  ])('round-trips with boardToCamera (%s)', (_name, m) => {
    for (const p of [
      { x: 0, y: 0 },
      { x: 1920, y: 1080 },
      { x: 333, y: 777 },
    ]) {
      const back = cameraToBoard(boardToCamera(p, m), m);
      expect(back.x).toBeCloseTo(p.x, 6);
      expect(back.y).toBeCloseTo(p.y, 6);
    }
  });
});

describe('clampToBoard', () => {
  test('clamps to the board', () => {
    expect(clampToBoard({ x: -5, y: 2000 }, board)).toEqual({ x: 0, y: 1080 });
  });
});

describe('fitRoi', () => {
  test('returns null with too few samples', () => {
    expect(fitRoi([{ x: 0.5, y: 0.5 }], 4 / 3, 16 / 9)).toBeNull();
  });

  test('fits inside the swept area so every board edge is reachable', () => {
    const samples = [];
    for (let i = 0; i <= 20; i++) {
      samples.push({ x: 0.3 + 0.4 * (i / 20), y: 0.35 });
      samples.push({ x: 0.3 + 0.4 * (i / 20), y: 0.7 });
    }
    const roi = fitRoi(samples, 4 / 3, 16 / 9, { margin: 0.02, minW: 0.1 });
    expect(roi).not.toBeNull();
    const r = roiRect(roi!, 4 / 3, 16 / 9);
    expect(r.x0).toBeGreaterThanOrEqual(0.3 - 1e-9);
    expect(r.x1).toBeLessThanOrEqual(0.7 + 1e-9);
    expect(r.y0).toBeGreaterThanOrEqual(0.35 - 1e-9);
    expect(r.y1).toBeLessThanOrEqual(0.7 + 1e-9);
  });
});
