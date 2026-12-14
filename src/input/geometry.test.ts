import { describe, expect, test } from 'vitest';
import { mulberry32 } from '../fixtures/rng';
import { DEFAULT_CAMERA, DEFAULT_POSE, synthHand, type HandPose } from '../fixtures/synthHand';
import { pinchRatio, pointerPoint, primaryHand } from './geometry';
import type { HandObservation } from './types';

const ASPECT = DEFAULT_CAMERA.width / DEFAULT_CAMERA.height;
const pose = (p: Partial<HandPose>): HandPose => ({ ...DEFAULT_POSE, ...p });
const at = { x: 0.5, y: 0.7 };

function imageOnly(h: HandObservation): HandObservation {
  return { ...h, world: undefined };
}

describe('pinchRatio', () => {
  test('is large for an open hand and small for a closed pinch', () => {
    expect(pinchRatio(synthHand(at, pose({ pinch: 0 })), ASPECT)).toBeGreaterThan(1);
    expect(pinchRatio(synthHand(at, pose({ pinch: 1 })), ASPECT)).toBeLessThan(0.2);
  });

  test.each([0.6, 1, 1.6])('is invariant to hand size / camera distance (scale %s)', (scale) => {
    const base = pinchRatio(synthHand(at, pose({ pinch: 0.5 })), ASPECT);
    expect(pinchRatio(synthHand(at, pose({ pinch: 0.5, scale })), ASPECT)).toBeCloseTo(base, 6);
    // Also when only image landmarks are available.
    const baseImg = pinchRatio(imageOnly(synthHand(at, pose({ pinch: 0.5 }))), ASPECT);
    expect(pinchRatio(imageOnly(synthHand(at, pose({ pinch: 0.5, scale }))), ASPECT)).toBeCloseTo(
      baseImg,
      6,
    );
  });

  test.each([-0.7, -0.3, 0.3, 0.7])('is invariant to in-plane roll (%s rad)', (roll) => {
    const base = pinchRatio(synthHand(at, pose({ pinch: 0.6 })), ASPECT);
    expect(pinchRatio(synthHand(at, pose({ pinch: 0.6, roll })), ASPECT)).toBeCloseTo(base, 6);
    // The aspect correction makes the image-landmark fallback rotation-invariant too.
    const baseImg = pinchRatio(imageOnly(synthHand(at, pose({ pinch: 0.6 }))), ASPECT);
    expect(pinchRatio(imageOnly(synthHand(at, pose({ pinch: 0.6, roll }))), ASPECT)).toBeCloseTo(
      baseImg,
      6,
    );
  });

  test('is identical for left and right hands', () => {
    for (const pinch of [0, 0.5, 1]) {
      expect(pinchRatio(synthHand(at, pose({ pinch, handedness: 'Left' })), ASPECT)).toBeCloseTo(
        pinchRatio(synthHand(at, pose({ pinch })), ASPECT),
        9,
      );
    }
  });

  test.each([0.4, 0.8, 1.1])('is invariant to out-of-plane tilt (%s rad)', (tilt) => {
    const flat = pinchRatio(synthHand(at, pose({ pinch: 0.5 })), ASPECT);
    expect(pinchRatio(synthHand(at, pose({ pinch: 0.5, tilt })), ASPECT)).toBeCloseTo(flat, 6);
    // The image-landmark fallback uses depth too, so it agrees when depth is accurate.
    const img = imageOnly(synthHand(at, pose({ pinch: 0.5, tilt })));
    expect(pinchRatio(img, ASPECT)).toBeCloseTo(flat, 6);
  });

  test('stays well separated from the thresholds under realistic noise', () => {
    const rand = mulberry32(3);
    const noise = { imagePx: 1.5, worldM: 0.002 };
    for (let i = 0; i < 200; i++) {
      const open = synthHand(at, pose({ pinch: 0.3 }), DEFAULT_CAMERA, noise, rand);
      const closed = synthHand(at, pose({ pinch: 1 }), DEFAULT_CAMERA, noise, rand);
      expect(pinchRatio(open, ASPECT)).toBeGreaterThan(0.45);
      expect(pinchRatio(closed, ASPECT)).toBeLessThan(0.3);
    }
  });
});

describe('pointerPoint', () => {
  test('is the midpoint of the thumb tip and index tip', () => {
    const h = synthHand(at, pose({ pinch: 0.2 }));
    const p = pointerPoint(h);
    expect(p.x).toBeCloseTo((h.landmarks[4]!.x + h.landmarks[8]!.x) / 2, 12);
    expect(p.y).toBeCloseTo((h.landmarks[4]!.y + h.landmarks[8]!.y) / 2, 12);
  });

  test('moves less than the index tip when the pinch closes', () => {
    const open = synthHand(at, pose({ pinch: 0.3 }));
    const closed = synthHand(at, pose({ pinch: 1 }));
    const moveMid = Math.hypot(
      pointerPoint(open).x - pointerPoint(closed).x,
      pointerPoint(open).y - pointerPoint(closed).y,
    );
    const moveIndex = Math.hypot(
      open.landmarks[8]!.x - closed.landmarks[8]!.x,
      open.landmarks[8]!.y - closed.landmarks[8]!.y,
    );
    expect(moveMid).toBeLessThan(moveIndex);
  });
});

describe('primaryHand', () => {
  test('returns null for no hands and the most confident hand otherwise', () => {
    expect(primaryHand([])).toBeNull();
    const a = { ...synthHand(at, DEFAULT_POSE), score: 0.6 };
    const b = { ...synthHand(at, DEFAULT_POSE), score: 0.9 };
    expect(primaryHand([a, b])).toBe(b);
  });

  test('skips malformed hands', () => {
    expect(primaryHand([{ landmarks: [], handedness: 'Right', score: 1 }])).toBeNull();
  });
});
