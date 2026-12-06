/**
 * Turns a stroke's centreline points into a smooth path: quadratic Bézier segments through the
 * midpoints of consecutive points, with the original points as control points. The curve is
 * smooth (C1) without overshooting, and it is computed identically for canvas rendering and
 * SVG export.
 */

export type PathCommand =
  | { op: 'M'; x: number; y: number }
  | { op: 'L'; x: number; y: number }
  | { op: 'Q'; cx: number; cy: number; x: number; y: number };

export function strokePath(points: readonly number[]): PathCommand[] {
  const n = Math.floor(points.length / 2);
  if (n === 0) return [];
  const x = (i: number) => points[2 * i]!;
  const y = (i: number) => points[2 * i + 1]!;
  const cmds: PathCommand[] = [{ op: 'M', x: x(0), y: y(0) }];
  if (n === 1) {
    // A zero-length segment with round caps renders as a dot.
    cmds.push({ op: 'L', x: x(0), y: y(0) });
    return cmds;
  }
  if (n === 2) {
    cmds.push({ op: 'L', x: x(1), y: y(1) });
    return cmds;
  }
  for (let i = 1; i < n - 1; i++) {
    cmds.push({
      op: 'Q',
      cx: x(i),
      cy: y(i),
      x: (x(i) + x(i + 1)) / 2,
      y: (y(i) + y(i + 1)) / 2,
    });
  }
  cmds.push({ op: 'L', x: x(n - 1), y: y(n - 1) });
  return cmds;
}

const round = (v: number) => Math.round(v * 10) / 10;

export function pathToSvgD(cmds: readonly PathCommand[]): string {
  return cmds
    .map((c) =>
      c.op === 'Q'
        ? `Q${round(c.cx)} ${round(c.cy)} ${round(c.x)} ${round(c.y)}`
        : `${c.op}${round(c.x)} ${round(c.y)}`,
    )
    .join('');
}

/** Minimal subset of CanvasRenderingContext2D needed to trace a path (eases testing). */
export interface PathSink {
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
}

export function tracePath(ctx: PathSink, cmds: readonly PathCommand[]): void {
  ctx.beginPath();
  for (const c of cmds) {
    if (c.op === 'M') ctx.moveTo(c.x, c.y);
    else if (c.op === 'L') ctx.lineTo(c.x, c.y);
    else ctx.quadraticCurveTo(c.cx, c.cy, c.x, c.y);
  }
}
