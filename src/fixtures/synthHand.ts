import { LM, type Handedness, type HandObservation, type Vec2, type Vec3 } from '../input/types';
import { gaussian } from './rng';

/**
 * A parametric synthetic hand that produces landmarks in the same shape as MediaPipe's
 * HandLandmarker: 21 normalised image landmarks plus 21 world landmarks in metres.
 *
 * It is a test instrument, not a realistic hand model. It gets the geometry the pipeline depends
 * on (palm triangle, thumb/index tips, pinch closure) roughly right, and lets tests control every
 * nuisance variable: position, size, in-plane roll, out-of-plane tilt, handedness and noise.
 */

/** Canonical open right hand, wrist at the origin, fingers pointing up (−y). Metres. */
const OPEN_HAND: readonly [number, number][] = [
  [0, 0], // 0 wrist
  [-0.025, -0.02], // 1 thumb CMC
  [-0.045, -0.045], // 2 thumb MCP
  [-0.06, -0.07], // 3 thumb IP
  [-0.07, -0.09], // 4 thumb tip
  [-0.022, -0.085], // 5 index MCP
  [-0.025, -0.125], // 6 index PIP
  [-0.026, -0.148], // 7 index DIP
  [-0.027, -0.168], // 8 index tip
  [0, -0.09], // 9 middle MCP
  [0, -0.135], // 10
  [0, -0.16], // 11
  [0, -0.182], // 12 middle tip
  [0.02, -0.085], // 13 ring MCP
  [0.022, -0.125], // 14
  [0.023, -0.148], // 15
  [0.024, -0.168], // 16 ring tip
  [0.038, -0.075], // 17 pinky MCP
  [0.043, -0.105], // 18
  [0.046, -0.123], // 19
  [0.048, -0.14], // 20 pinky tip
];

/** Where the thumb and index tips meet when fully pinched. */
const CONTACT: [number, number] = [-0.048, -0.125];
const THUMB_CLOSED: [number, number] = [CONTACT[0] - 0.005, CONTACT[1] + 0.004];
const INDEX_CLOSED: [number, number] = [CONTACT[0] + 0.005, CONTACT[1] - 0.004];

export interface HandPose {
  /** Pinch closure: 0 = open hand, 1 = finger pads touching. */
  pinch: number;
  /** Hand size multiplier (1 = adult average). */
  scale: number;
  /** In-plane rotation, radians. */
  roll: number;
  /** Out-of-plane tilt about the hand's horizontal axis, radians (foreshortens the image). */
  tilt: number;
  handedness: Handedness;
}

export const DEFAULT_POSE: HandPose = {
  pinch: 0,
  scale: 1,
  roll: 0,
  tilt: 0,
  handedness: 'Right',
};

export interface Camera {
  width: number;
  height: number;
  /** Image pixels per metre at the hand's depth (~1100 for a hand ~50 cm from a 640 px webcam). */
  pxPerMetre: number;
}

export const DEFAULT_CAMERA: Camera = { width: 640, height: 480, pxPerMetre: 1100 };

export interface Noise {
  /** Per-landmark Gaussian noise on image landmarks, in pixels. */
  imagePx: number;
  /** Per-landmark Gaussian noise on world landmarks, in metres. */
  worldM: number;
}

export const DEFAULT_NOISE: Noise = { imagePx: 1.2, worldM: 0.0015 };
export const NO_NOISE: Noise = { imagePx: 0, worldM: 0 };

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Hand-space 3D points (metres) for a pose: pinch applied, mirrored for a left hand, scaled, tilted, rolled. */
export function handSpacePoints(pose: HandPose): Vec3[] {
  const p = Math.min(Math.max(pose.pinch, 0), 1);
  const pts = OPEN_HAND.map(([x, y], i): [number, number] => {
    if (i === LM.THUMB_TIP) return [lerp(x, THUMB_CLOSED[0], p), lerp(y, THUMB_CLOSED[1], p)];
    if (i === LM.INDEX_TIP) return [lerp(x, INDEX_CLOSED[0], p), lerp(y, INDEX_CLOSED[1], p)];
    // Joints just below the tips follow halfway, so the finger shapes stay plausible.
    if (i === 3 || i === 7) return [lerp(x, CONTACT[0], p * 0.35), lerp(y, CONTACT[1], p * 0.35)];
    return [x, y];
  });
  const mirror = pose.handedness === 'Left' ? -1 : 1;
  const cosR = Math.cos(pose.roll);
  const sinR = Math.sin(pose.roll);
  const cosT = Math.cos(pose.tilt);
  const sinT = Math.sin(pose.tilt);
  return pts.map(([x0, y0]) => {
    const x = x0 * mirror * pose.scale;
    const y1 = y0 * pose.scale;
    // Tilt: rotate about the x axis (y → y·cos, z → y·sin).
    const y = y1 * cosT;
    const z = y1 * sinT;
    // Roll: rotate in the image plane.
    return { x: x * cosR - y * sinR, y: x * sinR + y * cosR, z };
  });
}

/**
 * Builds a MediaPipe-shaped observation with the wrist at `wrist` (normalised unmirrored image
 * coordinates).
 */
export function synthHand(
  wrist: Vec2,
  pose: HandPose,
  camera: Camera = DEFAULT_CAMERA,
  noise: Noise = NO_NOISE,
  rand: () => number = Math.random,
): HandObservation {
  const pts = handSpacePoints(pose);
  const sx = camera.pxPerMetre / camera.width;
  const sy = camera.pxPerMetre / camera.height;
  const nx = noise.imagePx / camera.width;
  const ny = noise.imagePx / camera.height;
  const landmarks = pts.map((p) => ({
    x: wrist.x + p.x * sx + (nx ? gaussian(rand) * nx : 0),
    y: wrist.y + p.y * sy + (ny ? gaussian(rand) * ny : 0),
    z: p.z * sx,
  }));
  // World landmarks are centred on the hand, like MediaPipe's.
  const c = pts.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y, z: a.z + p.z }), {
    x: 0,
    y: 0,
    z: 0,
  });
  const n = pts.length;
  const w = noise.worldM;
  const world = pts.map((p) => ({
    x: p.x - c.x / n + (w ? gaussian(rand) * w : 0),
    y: p.y - c.y / n + (w ? gaussian(rand) * w : 0),
    z: p.z - c.z / n + (w ? gaussian(rand) * w : 0),
  }));
  return { landmarks, world, handedness: pose.handedness, score: 0.95 };
}

/**
 * Offset from the wrist to the pointer point (thumb/index midpoint), in normalised image units.
 * Lets a scenario place the hand so its pointer lands exactly on a target.
 */
export function pointerOffset(pose: HandPose, camera: Camera = DEFAULT_CAMERA): Vec2 {
  const h = synthHand({ x: 0, y: 0 }, pose, camera);
  const t = h.landmarks[LM.THUMB_TIP]!;
  const i = h.landmarks[LM.INDEX_TIP]!;
  return { x: (t.x + i.x) / 2, y: (t.y + i.y) / 2 };
}

/** The pinch ratio the synthetic hand produces for a closure amount, measured on world landmarks. */
export function syntheticRatio(pinch: number): number {
  const pts = handSpacePoints({ ...DEFAULT_POSE, pinch });
  const d = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const palm =
    (d(pts[LM.WRIST]!, pts[LM.INDEX_MCP]!) +
      d(pts[LM.WRIST]!, pts[LM.PINKY_MCP]!) +
      d(pts[LM.INDEX_MCP]!, pts[LM.PINKY_MCP]!)) /
    3;
  return d(pts[LM.THUMB_TIP]!, pts[LM.INDEX_TIP]!) / palm;
}

/** Inverse of `syntheticRatio` (bisection), so scenarios can be written as "hold a ratio of 0.4". */
export function pinchForRatio(ratio: number): number {
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    // The ratio decreases as the pinch closes.
    if (syntheticRatio(mid) > ratio) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
