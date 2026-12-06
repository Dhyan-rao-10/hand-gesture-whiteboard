import type { BoardSize, Vec2 } from './types';

/**
 * Region of interest: the part of the camera frame that maps onto the whole board.
 * Coordinates are normalised and *mirrored* (selfie view: x = 0 is the user's left).
 *
 * Only the width is stored. The height is derived so the region has exactly the board's aspect
 * ratio in camera pixels, which makes the mapping uniform (no stretching, unlike the original
 * full-frame → full-canvas mapping). Keeping the region inside the frame also means the hand can
 * reach every edge of the board without leaving the camera's view.
 */
export interface Roi {
  /** Centre x, normalised mirrored frame coordinates. */
  cx: number;
  /** Centre y, normalised frame coordinates. */
  cy: number;
  /** Width as a fraction of the frame width. */
  w: number;
}

export const DEFAULT_ROI: Roi = { cx: 0.5, cy: 0.5, w: 0.7 };

export interface RoiRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Largest height the region may take, as a fraction of the frame height. */
const MAX_ROI_H = 0.96;

/**
 * Resolves a region into a concrete rectangle (normalised mirrored frame coordinates).
 * `frameAspect` = frame width / height in pixels; `boardAspect` = board width / height.
 * If the derived height doesn't fit, the region shrinks uniformly, and it is then shifted to
 * stay fully inside the frame.
 */
export function roiRect(roi: Roi, frameAspect: number, boardAspect: number): RoiRect {
  let w = Math.min(Math.max(roi.w, 0.05), 1);
  let h = (w * frameAspect) / boardAspect;
  if (h > MAX_ROI_H) {
    w *= MAX_ROI_H / h;
    h = MAX_ROI_H;
  }
  const cx = clamp(roi.cx, w / 2, 1 - w / 2);
  const cy = clamp(roi.cy, h / 2, 1 - h / 2);
  return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export interface Mapping {
  frameAspect: number;
  board: BoardSize;
  roi: Roi;
}

/**
 * Maps a point in normalised *unmirrored* camera coordinates (as MediaPipe reports them) to
 * board units. The result is not clamped; use `clampToBoard` for that.
 */
export function cameraToBoard(p: Vec2, m: Mapping): Vec2 {
  const r = roiRect(m.roi, m.frameAspect, m.board.width / m.board.height);
  const mx = 1 - p.x; // mirror for the selfie view
  return {
    x: ((mx - r.x0) / (r.x1 - r.x0)) * m.board.width,
    y: ((p.y - r.y0) / (r.y1 - r.y0)) * m.board.height,
  };
}

/** Inverse of `cameraToBoard`. Used by fixtures and to draw the region on the camera preview. */
export function boardToCamera(p: Vec2, m: Mapping): Vec2 {
  const r = roiRect(m.roi, m.frameAspect, m.board.width / m.board.height);
  const mx = r.x0 + (p.x / m.board.width) * (r.x1 - r.x0);
  return { x: 1 - mx, y: r.y0 + (p.y / m.board.height) * (r.y1 - r.y0) };
}

export function clampToBoard(p: Vec2, board: BoardSize): Vec2 {
  return { x: clamp(p.x, 0, board.width), y: clamp(p.y, 0, board.height) };
}

/**
 * Fits a region to a set of observed pointer positions (normalised *mirrored* frame
 * coordinates), e.g. from a calibration sweep where the user traces the edges of where they can
 * comfortably reach. The region fits *inside* the swept bounding box, shrunk by `margin`, so
 * every board edge stays within reach. It keeps the board aspect ratio and is never narrower
 * than `minW`.
 */
export function fitRoi(
  samples: readonly Vec2[],
  frameAspect: number,
  boardAspect: number,
  { margin = 0.04, minW = 0.3 }: { margin?: number; minW?: number } = {},
): Roi | null {
  if (samples.length < 10) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of samples) {
    x0 = Math.min(x0, s.x);
    y0 = Math.min(y0, s.y);
    x1 = Math.max(x1, s.x);
    y1 = Math.max(y1, s.y);
  }
  // The region must fit inside the reachable box in both directions: take the tighter limit.
  const wFromWidth = x1 - x0 - 2 * margin;
  const wFromHeight = ((y1 - y0 - 2 * margin) * boardAspect) / frameAspect;
  const w = clamp(Math.min(wFromWidth, wFromHeight), minW, 1);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w };
}
