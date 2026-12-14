import type { Vec2 } from '../input/types';

/** A committed vector stroke. Points are a flat [x0, y0, x1, y1, …] array in board units. */
export interface Stroke {
  readonly id: string;
  readonly color: string;
  readonly width: number;
  readonly points: readonly number[];
  /** Axis-aligned bounds of the centreline (no width), for quick hit-test rejection. */
  readonly bounds: { x0: number; y0: number; x1: number; y1: number };
}

export function strokeBounds(points: readonly number[]): Stroke['bounds'] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i]!;
    const y = points[i + 1]!;
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

export function makeStroke(
  id: string,
  color: string,
  width: number,
  points: readonly number[],
): Stroke {
  return { id, color, width, points, bounds: strokeBounds(points) };
}

/** Distance from point p to segment ab. */
export function pointSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function cross(o: Vec2, a: Vec2, b: Vec2): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** True if segments ab and cd properly intersect or touch. */
function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Minimum distance between segments ab and cd. */
export function segmentSegmentDistance(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointSegmentDistance(a, c, d),
    pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b),
    pointSegmentDistance(d, a, b),
  );
}

/**
 * True if an eraser of `radius` swept along segment ab touches the stroke's inked area
 * (centreline distance ≤ radius + half the stroke width).
 */
export function eraserHitsStroke(a: Vec2, b: Vec2, radius: number, stroke: Stroke): boolean {
  const reach = radius + stroke.width / 2;
  const bb = stroke.bounds;
  if (
    Math.max(a.x, b.x) < bb.x0 - reach ||
    Math.min(a.x, b.x) > bb.x1 + reach ||
    Math.max(a.y, b.y) < bb.y0 - reach ||
    Math.min(a.y, b.y) > bb.y1 + reach
  ) {
    return false;
  }
  const pts = stroke.points;
  if (pts.length === 2) {
    return pointSegmentDistance({ x: pts[0]!, y: pts[1]! }, a, b) <= reach;
  }
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const c = { x: pts[i]!, y: pts[i + 1]! };
    const d = { x: pts[i + 2]!, y: pts[i + 3]! };
    if (segmentSegmentDistance(a, b, c, d) <= reach) return true;
  }
  return false;
}
