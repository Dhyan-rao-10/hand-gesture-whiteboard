/**
 * Core data types for the gesture pipeline. Everything in `src/input` is framework-free:
 * no DOM, no React. That keeps it unit-testable in Node and replayable from fixtures.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type Handedness = 'Left' | 'Right';

/** One detected hand, in the shape MediaPipe's HandLandmarker produces. */
export interface HandObservation {
  /**
   * 21 landmarks. x/y are normalised to [0, 1] of the *unmirrored* camera frame.
   * z is relative depth with roughly the same scale as x.
   */
  landmarks: Vec3[];
  /** 21 landmarks in metres, centred on the hand (MediaPipe "world landmarks"). Optional. */
  world?: Vec3[];
  handedness: Handedness;
  /** Detection confidence in [0, 1]. */
  score: number;
}

/** One processed camera frame (or one replayed fixture frame). */
export interface HandFrame {
  /** Frame timestamp in milliseconds (performance.now() timebase, or fixture time). */
  t: number;
  /** Camera frame size in pixels; only the aspect ratio matters to the pipeline. */
  width: number;
  height: number;
  hands: HandObservation[];
  /** Optional timing info for the performance HUD. */
  timing?: FrameTiming;
}

export interface FrameTiming {
  /** performance.now() when the frame was presented by the camera (best estimate). */
  frameTime: number;
  /** Time spent inside the landmark model, ms (absent for replays, which run no model). */
  inferenceMs?: number;
}

/** Size of the logical board, in board units. */
export interface BoardSize {
  width: number;
  height: number;
}

/** MediaPipe hand landmark indices used by the pipeline. */
export const LM = {
  WRIST: 0,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  PINKY_MCP: 17,
} as const;

export const LANDMARK_COUNT = 21;
