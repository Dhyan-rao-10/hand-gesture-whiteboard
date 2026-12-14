import { DEFAULT_PIPELINE, type PipelineConfig } from '../input/config';
import type { HandFrame } from '../input/types';
import { runFrames } from './harness';
import { percentile } from './metrics';

export interface SessionReport {
  durationS: number;
  frames: number;
  /** Share of frames with a hand (0–1). */
  handShare: number;
  strokes: number;
  activations: number;
  downs: number;
  ups: number;
  /** Pinch-ratio distribution over frames with a hand: what to look at when re-tuning. */
  pinch: { p5: number; p25: number; p50: number } | null;
}

/** Runs a (recorded) session through the app's input path and summarises it. */
export function evaluateSession(
  frames: readonly HandFrame[],
  config: PipelineConfig = DEFAULT_PIPELINE,
): SessionReport {
  const r = runFrames(frames, config);
  const pinches = r.outputs.flatMap((o) => (o.pinch === null ? [] : [o.pinch]));
  const first = frames[0]?.t ?? 0;
  const last = frames[frames.length - 1]?.t ?? first;
  return {
    durationS: (last - first) / 1000,
    frames: frames.length,
    handShare: frames.length ? pinches.length / frames.length : 0,
    strokes: r.strokes.length,
    activations: r.activations.length,
    downs: r.events.filter((e) => e.type === 'down').length,
    ups: r.events.filter((e) => e.type === 'up').length,
    pinch: pinches.length
      ? {
          p5: percentile(pinches, 5),
          p25: percentile(pinches, 25),
          p50: percentile(pinches, 50),
        }
      : null,
  };
}
