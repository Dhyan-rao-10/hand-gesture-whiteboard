import { LANDMARK_COUNT, type HandFrame, type HandObservation, type Vec3 } from '../input/types';

/**
 * On-disk format for recorded hand sessions (made by the in-app recorder, `?record`).
 * Compact: landmarks are flattened [x, y, z, …] arrays rounded to 5 decimals. A 30 s
 * session is ~1 MB of JSON.
 */
export interface SessionFile {
  format: 'hand-session';
  version: 1;
  createdAt: string;
  note?: string;
  width: number;
  height: number;
  /**
   * Optional assertions for `src/fixtures/recorded/` (checked by `npm test` and reported by
   * `npm run fixtures`). Fill in by hand after recording: e.g. a hover-only clip gets
   * `{ "strokes": 0 }`, a clip where you drew three strokes gets `{ "strokes": 3 }`.
   */
  expect?: SessionExpectations;
  frames: {
    t: number;
    hands: { h: 'L' | 'R'; s: number; lm: number[]; w?: number[] }[];
  }[];
}

export interface SessionExpectations {
  /** Exact number of strokes the session should produce. */
  strokes?: number;
}

const r5 = (v: number) => Math.round(v * 1e5) / 1e5;

function flatten(points: readonly Vec3[]): number[] {
  const out: number[] = [];
  for (const p of points) out.push(r5(p.x), r5(p.y), r5(p.z));
  return out;
}

function unflatten(a: readonly number[]): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i + 2 < a.length; i += 3) out.push({ x: a[i]!, y: a[i + 1]!, z: a[i + 2]! });
  return out;
}

export function encodeSession(
  frames: readonly HandFrame[],
  meta: { note?: string; createdAt?: string } = {},
): SessionFile {
  const first = frames[0];
  const t0 = first?.t ?? 0;
  return {
    format: 'hand-session',
    version: 1,
    createdAt: meta.createdAt ?? new Date().toISOString(),
    ...(meta.note ? { note: meta.note } : {}),
    width: first?.width ?? 640,
    height: first?.height ?? 480,
    frames: frames.map((f) => ({
      t: Math.round((f.t - t0) * 10) / 10,
      hands: f.hands.map((h) => ({
        h: h.handedness === 'Left' ? 'L' : 'R',
        s: r5(h.score),
        lm: flatten(h.landmarks),
        ...(h.world ? { w: flatten(h.world) } : {}),
      })),
    })),
  };
}

export class SessionFormatError extends Error {
  override name = 'SessionFormatError';
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Reads the optional `expect` block of a session file (null if absent or malformed). */
export function sessionExpectations(data: unknown): SessionExpectations | null {
  const e = (data as Partial<SessionFile> | null)?.expect;
  if (!e || typeof e !== 'object') return null;
  return isNum(e.strokes) && e.strokes >= 0 ? { strokes: Math.round(e.strokes) } : null;
}

/** Validates and decodes a session file. Throws SessionFormatError on malformed input. */
export function decodeSession(data: unknown): HandFrame[] {
  const d = data as Partial<SessionFile> | null;
  if (!d || d.format !== 'hand-session' || d.version !== 1 || !Array.isArray(d.frames)) {
    throw new SessionFormatError('Not a hand-session v1 file');
  }
  if (!isNum(d.width) || !isNum(d.height) || d.width <= 0 || d.height <= 0) {
    throw new SessionFormatError('Invalid frame size');
  }
  const { width, height } = d;
  let lastT = -Infinity;
  return d.frames.map((f, i) => {
    if (!f || !isNum(f.t) || f.t < lastT || !Array.isArray(f.hands)) {
      throw new SessionFormatError(`Invalid frame ${i}`);
    }
    lastT = f.t;
    const hands: HandObservation[] = f.hands.map((h) => {
      const n = LANDMARK_COUNT * 3;
      if (!h || !Array.isArray(h.lm) || h.lm.length !== n || !h.lm.every(isNum)) {
        throw new SessionFormatError(`Invalid landmarks in frame ${i}`);
      }
      if (h.w !== undefined && (!Array.isArray(h.w) || h.w.length !== n || !h.w.every(isNum))) {
        throw new SessionFormatError(`Invalid world landmarks in frame ${i}`);
      }
      return {
        landmarks: unflatten(h.lm),
        ...(h.w ? { world: unflatten(h.w) } : {}),
        handedness: h.h === 'L' ? 'Left' : 'Right',
        score: isNum(h.s) ? h.s : 1,
      };
    });
    return { t: f.t, width, height, hands };
  });
}
