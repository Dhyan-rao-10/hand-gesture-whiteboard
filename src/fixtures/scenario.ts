import { BOARD } from '../input/config';
import { boardToCamera, DEFAULT_ROI, type Roi } from '../input/mapping';
import type { BoardSize, HandFrame, Vec2 } from '../input/types';
import { mulberry32 } from './rng';
import {
  DEFAULT_CAMERA,
  DEFAULT_NOISE,
  DEFAULT_POSE,
  pointerOffset,
  synthHand,
  type Camera,
  type HandPose,
  type Noise,
} from './synthHand';

/** What the synthetic user *meant* at each frame: the ground truth for metrics. */
export interface TruthFrame {
  t: number;
  present: boolean;
  /** Intended pointer position, board units. */
  point: Vec2;
  /** Intended pinch closure (0..1). */
  pinch: number;
}

export interface Scenario {
  frames: HandFrame[];
  truth: TruthFrame[];
}

export interface ScenarioOptions {
  fps: number;
  camera: Camera;
  noise: Noise;
  pose: Omit<HandPose, 'pinch'>;
  roi: Roi;
  board: BoardSize;
  seed: number;
}

export const DEFAULT_SCENARIO: ScenarioOptions = {
  fps: 30,
  camera: DEFAULT_CAMERA,
  noise: DEFAULT_NOISE,
  pose: DEFAULT_POSE,
  roi: DEFAULT_ROI,
  board: BOARD,
  seed: 1,
};

/** Minimum-jerk easing (like a natural reaching movement). */
function ease(t: number): number {
  return t * t * t * (10 - 15 * t + 6 * t * t);
}

function lerp2(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/**
 * Fluent builder for synthetic landmark sequences, authored in *board* coordinates:
 * "hover here, pinch, trace this path, release". Each step emits frames at the configured
 * frame rate with noise, so the output exercises the real pipeline end to end.
 */
export class ScenarioBuilder {
  readonly options: ScenarioOptions;
  private readonly rand: () => number;
  private readonly frames: HandFrame[] = [];
  private readonly truth: TruthFrame[] = [];
  private t = 0;
  private point: Vec2;
  private pinch = 0;
  /** Glitches to apply to upcoming frames, by kind. */
  private pendingGlitch: { kind: 'open' | 'lost'; frames: number } | null = null;

  constructor(options: Partial<ScenarioOptions> = {}) {
    this.options = { ...DEFAULT_SCENARIO, ...options };
    this.rand = mulberry32(this.options.seed);
    this.point = { x: this.options.board.width / 2, y: this.options.board.height / 2 };
  }

  private get dt(): number {
    return 1000 / this.options.fps;
  }

  private emit(present: boolean): void {
    const { camera, noise, pose, roi, board } = this.options;
    let pinch = this.pinch;
    let visible = present;
    if (this.pendingGlitch && present) {
      if (this.pendingGlitch.kind === 'lost') visible = false;
      else pinch = 0; // a misdetection that reports the fingers wide open for a frame
      this.pendingGlitch.frames -= 1;
      if (this.pendingGlitch.frames <= 0) this.pendingGlitch = null;
    }
    const frame: HandFrame = { t: this.t, width: camera.width, height: camera.height, hands: [] };
    if (visible) {
      const fullPose: HandPose = { ...pose, pinch };
      const target = boardToCamera(this.point, {
        frameAspect: camera.width / camera.height,
        board,
        roi,
      });
      const off = pointerOffset(fullPose, camera);
      frame.hands.push(
        synthHand({ x: target.x - off.x, y: target.y - off.y }, fullPose, camera, noise, this.rand),
      );
    }
    this.frames.push(frame);
    this.truth.push({ t: this.t, present, point: { ...this.point }, pinch: this.pinch });
    this.t += this.dt;
  }

  /** Moves the hand instantly (no frames emitted). */
  at(point: Vec2): this {
    this.point = { ...point };
    return this;
  }

  /** Sets the pinch closure instantly (no frames emitted). */
  setPinch(pinch: number): this {
    this.pinch = pinch;
    return this;
  }

  /** Holds still for `ms`. */
  hold(ms: number): this {
    const n = Math.max(1, Math.round(ms / this.dt));
    for (let i = 0; i < n; i++) this.emit(true);
    return this;
  }

  /** Changes the pinch closure smoothly in place over `ms`. */
  pinchTo(target: number, ms = 130): this {
    const from = this.pinch;
    const n = Math.max(1, Math.round(ms / this.dt));
    for (let i = 1; i <= n; i++) {
      this.pinch = from + (target - from) * ease(i / n);
      this.emit(true);
    }
    return this;
  }

  /** Moves to `to` over `ms` with a natural velocity profile. */
  moveTo(to: Vec2, ms: number): this {
    const from = { ...this.point };
    const n = Math.max(1, Math.round(ms / this.dt));
    for (let i = 1; i <= n; i++) {
      this.point = lerp2(from, to, ease(i / n));
      this.emit(true);
    }
    return this;
  }

  /** Traces a polyline at a constant speed (board units per second). */
  path(points: readonly Vec2[], speed = 700): this {
    for (const target of points) {
      const from = { ...this.point };
      const len = Math.hypot(target.x - from.x, target.y - from.y);
      const n = Math.max(1, Math.round(((len / speed) * 1000) / this.dt));
      for (let i = 1; i <= n; i++) {
        this.point = lerp2(from, target, i / n);
        this.emit(true);
      }
    }
    return this;
  }

  /** Follows a parametric path `at(ms since start)` for `ms`, one sample per frame. */
  follow(at: (ms: number) => Vec2, ms: number): this {
    const n = Math.max(1, Math.round(ms / this.dt));
    for (let i = 1; i <= n; i++) {
      this.point = at(i * this.dt);
      this.emit(true);
    }
    return this;
  }

  /** Convenience: move to the first point, pinch, trace the polyline, release, settle. */
  stroke(points: readonly Vec2[], { speed = 700, closed = 1 } = {}): this {
    const [first, ...rest] = points;
    if (!first) return this;
    this.moveTo(first, 250).pinchTo(closed).hold(60).path(rest, speed).hold(60).pinchTo(0);
    return this.hold(150);
  }

  /** The hand leaves the camera's view for `ms`. */
  lose(ms: number): this {
    const n = Math.max(1, Math.round(ms / this.dt));
    for (let i = 0; i < n; i++) this.emit(false);
    return this;
  }

  /** Corrupts the next `frames` frames: 'open' = pinch misread as open, 'lost' = hand missing. */
  glitch(kind: 'open' | 'lost', frames = 1): this {
    this.pendingGlitch = { kind, frames };
    return this;
  }

  /** Adds a random walk "hover" of `ms` around the current point (wobble in board units). */
  wander(ms: number, wobble = 40): this {
    const centre = { ...this.point };
    const n = Math.max(1, Math.round(ms / this.dt));
    const phase = this.rand() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 4 + phase;
      this.point = { x: centre.x + Math.cos(a) * wobble, y: centre.y + Math.sin(a * 0.7) * wobble };
      this.emit(true);
    }
    return this;
  }

  build(): Scenario {
    return { frames: [...this.frames], truth: [...this.truth] };
  }
}
