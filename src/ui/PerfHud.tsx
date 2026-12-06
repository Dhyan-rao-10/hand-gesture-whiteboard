import type { PerfStats } from '../app/perf';
import type { Delegate } from '../vision/landmarker';

const ms = (v: number) => (Number.isFinite(v) ? `${v.toFixed(1)} ms` : '–');

/** Live performance numbers (toggle with H or ?hud). See docs/PERFORMANCE.md for what each means. */
export function PerfHud({ perf, delegate }: { perf: PerfStats; delegate: Delegate | null }) {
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
      <dt>Delegate</dt>
      <dd>{delegate ?? '–'}</dd>
    </dl>
  );
}
