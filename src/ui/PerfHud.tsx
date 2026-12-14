import { useSyncExternalStore } from 'react';
import type { PerfStats } from '../app/perf';
import type { InferenceMode } from '../vision/inference';
import type { Delegate } from '../vision/landmarker';

const ms = (v: number) => (Number.isFinite(v) ? `${v.toFixed(1)} ms` : '–');

/** Live performance numbers (toggle with H or ?hud). See docs/PERFORMANCE.md for what each means. */
interface Props {
  /** The engine's perf channel. Subscribed here, not in App, so only the HUD re-renders. */
  source: { subscribePerf(l: () => void): () => void; getPerf(): PerfStats };
  delegate: Delegate | null;
  inference: InferenceMode | null;
}

export function PerfHud({ source, delegate, inference }: Props) {
  const perf = useSyncExternalStore(source.subscribePerf, source.getPerf);
  return (
    <dl className="perf-hud" aria-label="Performance statistics" data-testid="perf-hud">
      <dt>Tracking</dt>
      <dd>{perf.fps} fps</dd>
      <dt>Inference p50/p95</dt>
      <dd>
        {ms(perf.inferenceP50)} / {ms(perf.inferenceP95)}
      </dd>
      <dt>Frame→ink p50/p95</dt>
      <dd>
        {ms(perf.latencyP50)} / {ms(perf.latencyP95)}
      </dd>
      <dt>Pipeline p95</dt>
      <dd>{ms(perf.pipelineP95)}</dd>
      <dt>Long tasks (5 s)</dt>
      <dd>{perf.longTasks}</dd>
      <dt>Inference on</dt>
      <dd>
        {delegate ? `${delegate} · ${inference === 'worker' ? 'worker' : 'main thread'}` : '–'}
      </dd>
    </dl>
  );
}
