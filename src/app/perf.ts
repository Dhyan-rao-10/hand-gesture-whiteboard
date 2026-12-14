/** Fixed-size ring buffer of numbers with percentile queries, for live performance stats. */
export class RollingSamples {
  private buf: number[] = [];
  private i = 0;

  constructor(private readonly size = 120) {}

  push(v: number): void {
    if (!Number.isFinite(v)) return;
    if (this.buf.length < this.size) this.buf.push(v);
    else this.buf[this.i] = v;
    this.i = (this.i + 1) % this.size;
  }

  get count(): number {
    return this.buf.length;
  }

  clear(): void {
    this.buf = [];
    this.i = 0;
  }

  /** Nearest-rank percentile (p in [0, 100]); NaN when empty. */
  percentile(p: number): number {
    if (this.buf.length === 0) return Number.NaN;
    const sorted = [...this.buf].sort((a, b) => a - b);
    const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return sorted[rank]!;
  }
}

export interface PerfStats {
  /** Hand frames processed per second. */
  fps: number;
  inferenceP50: number;
  inferenceP95: number;
  /** Camera frame time → the animation frame that painted its result, ms. */
  latencyP50: number;
  latencyP95: number;
  /** Pipeline (filter + state machine + routing) cost per frame, ms. */
  pipelineP95: number;
  /** Main-thread long tasks (> 50 ms) seen in the last few seconds. */
  longTasks: number;
}

export const EMPTY_PERF: PerfStats = {
  fps: 0,
  inferenceP50: Number.NaN,
  inferenceP95: Number.NaN,
  latencyP50: Number.NaN,
  latencyP95: Number.NaN,
  pipelineP95: Number.NaN,
  longTasks: 0,
};
