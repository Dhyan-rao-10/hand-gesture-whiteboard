import { LM, type HandObservation, type Vec2, type Vec3 } from './types';

export function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function at(points: readonly Vec3[], i: number): Vec3 {
  const p = points[i];
  if (!p) throw new Error(`Missing landmark ${i}`);
  return p;
}

/**
 * Palm size: the mean edge length of the rigid palm triangle (wrist, index MCP, pinky MCP).
 * These joints barely move relative to each other whatever the fingers do, so this is a
 * stable yardstick for normalising other distances.
 */
export function palmSize(points: readonly Vec3[]): number {
  const w = at(points, LM.WRIST);
  const i = at(points, LM.INDEX_MCP);
  const p = at(points, LM.PINKY_MCP);
  return (dist3(w, i) + dist3(w, p) + dist3(i, p)) / 3;
}

/**
 * Converts normalised image landmarks into an isotropic space: x and z are measured in
 * frame widths, y in frame heights. Multiplying x and z by the aspect ratio puts all three
 * axes in "frame height" units.
 */
function isotropic(points: readonly Vec3[], aspect: number): Vec3[] {
  return points.map((p) => ({ x: p.x * aspect, y: p.y, z: p.z * aspect }));
}

/**
 * Pinch ratio = |thumb tip − index tip| / palm size. It is dimensionless, so it doesn't
 * depend on distance from the camera, screen size or hand size.
 *
 * World landmarks (metres) are preferred: they are 3D, so the ratio also survives in-plane and
 * out-of-plane rotation. Normalised image landmarks are the fallback, corrected for aspect ratio
 * (the original app measured this distance in anisotropic canvas pixels).
 *
 * Typical values: ~0.15 when the finger pads touch, ~1.0+ for an open hand.
 */
export function pinchRatio(hand: HandObservation, frameAspect: number): number {
  const pts =
    hand.world && hand.world.length > LM.PINKY_MCP
      ? hand.world
      : isotropic(hand.landmarks, frameAspect);
  const size = palmSize(pts);
  if (!(size > 1e-9)) return Number.POSITIVE_INFINITY;
  return dist3(at(pts, LM.THUMB_TIP), at(pts, LM.INDEX_TIP)) / size;
}

/**
 * The point that acts as the pen tip: the midpoint of the thumb tip and index tip, in
 * normalised (unmirrored) image coordinates. When the fingers close, this midpoint stays near
 * the contact point, so the cursor moves less at pinch onset than with the index tip alone.
 */
export function pointerPoint(hand: HandObservation): Vec2 {
  const t = at(hand.landmarks, LM.THUMB_TIP);
  const i = at(hand.landmarks, LM.INDEX_TIP);
  return { x: (t.x + i.x) / 2, y: (t.y + i.y) / 2 };
}

/** Picks the hand to track: the most confident one. */
export function primaryHand(hands: readonly HandObservation[]): HandObservation | null {
  let best: HandObservation | null = null;
  for (const h of hands) {
    if (h.landmarks.length <= LM.PINKY_MCP) continue;
    if (!best || h.score > best.score) best = h;
  }
  return best;
}
