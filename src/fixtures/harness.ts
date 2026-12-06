import { AirController } from '../board/airController';
import { BoardStore } from '../board/store';
import type { Stroke } from '../board/stroke';
import type { ToolbarItemId } from '../board/toolbarLayout';
import { DEFAULT_PIPELINE, type PipelineConfig } from '../input/config';
import { pinchRatio, primaryHand } from '../input/geometry';
import type { GestureEvent } from '../input/gestureMachine';
import { GesturePipeline, type PipelineOutput } from '../input/pipeline';
import type { HandFrame, Vec2 } from '../input/types';
import type { Scenario, TruthFrame } from './scenario';

export interface RunResult {
  outputs: PipelineOutput[];
  events: GestureEvent[];
  strokes: readonly Stroke[];
  activations: ToolbarItemId[];
  store: BoardStore;
}

/**
 * Runs frames through exactly the code path the app uses (pipeline → air controller →
 * board store), minus rendering. Used by the scenario tests, the benchmark and the
 * fixture-metrics script.
 */
export function runFrames(
  frames: readonly HandFrame[],
  config: PipelineConfig = DEFAULT_PIPELINE,
): RunResult {
  const store = new BoardStore();
  const activations: ToolbarItemId[] = [];
  const activate = store.activate.bind(store);
  store.activate = (id) => {
    activations.push(id);
    activate(id);
  };
  const air = new AirController(store);
  const pipeline = new GesturePipeline(config);
  const outputs: PipelineOutput[] = [];
  const events: GestureEvent[] = [];
  for (const f of frames) {
    const out = pipeline.process(f);
    air.handle(out.pointer, out.phase, out.events);
    outputs.push(out);
    events.push(...out.events);
  }
  const last = frames[frames.length - 1];
  const tail = pipeline.reset(last ? last.t + 1 : 0);
  air.handle(null, 'absent', tail);
  events.push(...tail);
  return { outputs, events, strokes: store.getSnapshot().strokes, activations, store };
}

/** Number of distinct pinch episodes the synthetic user *intended* (closure ≥ 0.5). */
export function intendedStrokes(truth: readonly TruthFrame[]): number {
  let n = 0;
  let down = false;
  for (const f of truth) {
    const d = f.present && f.pinch >= 0.5;
    if (d && !down) n++;
    down = d;
  }
  return n;
}

/** Intended stroke paths (board points while the synthetic user was pinching). */
export function intendedPaths(truth: readonly TruthFrame[]): Vec2[][] {
  const paths: Vec2[][] = [];
  let cur: Vec2[] | null = null;
  for (const f of truth) {
    const d = f.present && f.pinch >= 0.5;
    if (d) {
      if (!cur) {
        cur = [];
        paths.push(cur);
      }
      cur.push(f.point);
    } else {
      cur = null;
    }
  }
  return paths;
}

export function firstPoint(s: Stroke): Vec2 {
  return { x: s.points[0]!, y: s.points[1]! };
}

export function lastPoint(s: Stroke): Vec2 {
  const n = s.points.length;
  return { x: s.points[n - 2]!, y: s.points[n - 1]! };
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Baseline for comparison: a single threshold on the *same* pinch ratio, with no hysteresis,
 * no debouncing and no loss grace. This is roughly what most tutorial implementations do
 * (the original app did the same with a raw pixel distance). Returns the number of strokes
 * it would have started.
 */
export function naiveStrokeCount(frames: readonly HandFrame[], threshold = 0.375): number {
  let down = false;
  let n = 0;
  for (const f of frames) {
    const hand = primaryHand(f.hands);
    const pinched = hand ? pinchRatio(hand, f.width / f.height) < threshold : false;
    if (pinched && !down) n++;
    down = pinched;
  }
  return n;
}

export function strokesPerMinute(strokes: number, scenario: Scenario): number {
  const frames = scenario.frames;
  if (frames.length < 2) return 0;
  const ms = frames[frames.length - 1]!.t - frames[0]!.t;
  return (strokes / ms) * 60_000;
}
