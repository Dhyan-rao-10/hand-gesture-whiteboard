/**
 * `npm run bench`: measures the gesture pipeline on synthetic landmark sequences with known
 * ground truth. Everything here runs the same code as the app (minus camera and rendering).
 *
 * Board units: the board is 1920×1080 units, so 1 unit = 1 CSS pixel on a 1920-wide board.
 * Synthetic noise is Gaussian on the *camera* landmarks (default 1.2 px at 640×480), which the
 * camera→board mapping magnifies about 4.3×.
 *
 * Caveat: these are synthetic numbers. They compare designs fairly (same frames in, different
 * pipelines) but say nothing about MediaPipe's real noise. Real-camera numbers come from the
 * in-app HUD and recorded sessions (see docs/PERFORMANCE.md).
 */
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { buildDemoScenario } from '../src/fixtures/demo';
import { intendedStrokes, naiveStrokeCount, runFrames } from '../src/fixtures/harness';
import {
  estimateLag,
  jitterRms,
  meanError,
  percentile,
  pointerSeries,
  truthSeries,
} from '../src/fixtures/metrics';
import { ScenarioBuilder, type ScenarioOptions } from '../src/fixtures/scenario';
import { pinchForRatio } from '../src/fixtures/synthHand';
import { DEFAULT_PIPELINE, type PipelineConfig } from '../src/input/config';
import type { OneEuroParams } from '../src/input/oneEuro';
import { GesturePipeline } from '../src/input/pipeline';
import type { Vec2 } from '../src/input/types';

const CENTRE: Vec2 = { x: 960, y: 500 };
const WARMUP_MS = 500;

const f1 = (v: number) => v.toFixed(1);
const f2 = (v: number) => v.toFixed(2);

function table(headers: string[], rows: (string | number)[][]): string {
  const all = [headers, ...rows.map((r) => r.map(String))];
  const widths = headers.map((_, i) => Math.max(...all.map((r) => r[i]!.length)));
  const line = (r: string[]) => `| ${r.map((c, i) => c.padEnd(widths[i]!)).join(' | ')} |`;
  return [
    line(headers),
    `| ${widths.map((w) => '-'.repeat(w)).join(' | ')} |`,
    ...all.slice(1).map(line),
  ].join('\n');
}

function withFilter(filter: Partial<OneEuroParams>): PipelineConfig {
  return { ...DEFAULT_PIPELINE, filter: { ...DEFAULT_PIPELINE.filter, ...filter } };
}

/** Hand held still (open, hovering) for 5 s. */
function stillScenario(opts: Partial<ScenarioOptions>, seed = 3) {
  return new ScenarioBuilder({ ...opts, seed })
    .at(CENTRE)
    .setPinch(pinchForRatio(0.8))
    .hold(5000)
    .build();
}

/** Hovering hand tracing a circle (radius 250) at a constant speed for 3 s. */
function circleScenario(speed: number, opts: Partial<ScenarioOptions> = {}, seed = 5) {
  const r = 250;
  const omega = speed / r / 1000; // radians per ms
  const at = (ms: number): Vec2 => ({
    x: CENTRE.x + Math.cos(omega * ms) * r,
    y: CENTRE.y + Math.sin(omega * ms) * r,
  });
  return new ScenarioBuilder({ ...opts, seed })
    .at(at(0))
    .setPinch(pinchForRatio(0.8))
    .hold(300)
    .follow(at, 3000)
    .build();
}

function jitterOf(scenario: ReturnType<typeof stillScenario>, config = DEFAULT_PIPELINE) {
  const r = runFrames(scenario.frames, config);
  const pick = (w: 'pointer' | 'rawPointer') =>
    pointerSeries(r.outputs, w, WARMUP_MS).map((s) => s.p);
  return { raw: jitterRms(pick('rawPointer')), filtered: jitterRms(pick('pointer')) };
}

function motionOf(scenario: ReturnType<typeof circleScenario>, config = DEFAULT_PIPELINE) {
  const r = runFrames(scenario.frames, config);
  const truth = truthSeries(scenario.truth);
  const raw = pointerSeries(r.outputs, 'rawPointer', WARMUP_MS);
  const filt = pointerSeries(r.outputs, 'pointer', WARMUP_MS);
  return {
    rawLag: estimateLag(raw, truth),
    lag: estimateLag(filt, truth),
    rawErr: meanError(raw, truth),
    err: meanError(filt, truth),
  };
}

// ---- 1. jitter at rest ---------------------------------------------------------------------

function benchJitter(): string {
  const rows = [0.6, 1.2, 2.5].map((px) => {
    const j = jitterOf(stillScenario({ noise: { imagePx: px, worldM: 0.0015 } }));
    return [
      `${px} px${px === 1.2 ? ' (default)' : ''}`,
      f1(j.raw),
      f1(j.filtered),
      `${f1(j.raw / j.filtered)}×`,
    ];
  });
  return table(['Camera noise (σ)', 'Raw jitter (units RMS)', '1€ jitter', 'Reduction'], rows);
}

// ---- 2. lag while moving -------------------------------------------------------------------

function benchLag(): string {
  const rows = [300, 700, 1500].map((speed) => {
    const m = motionOf(circleScenario(speed));
    return [`${speed} units/s`, `${m.rawLag} ms`, `${m.lag} ms`, f1(m.rawErr), f1(m.err)];
  });
  return table(['Hand speed', 'Raw lag', '1€ lag', 'Raw mean error', '1€ mean error'], rows);
}

// ---- 3. filter tuning sweep ----------------------------------------------------------------

function benchSweep(): string {
  const still = stillScenario({});
  const moving = circleScenario(700);
  const rows: (string | number)[][] = [];
  for (const minCutoff of [0.5, 1.2, 3]) {
    for (const beta of [0, 0.004, 0.01, 0.02]) {
      const cfg = withFilter({ minCutoff, beta });
      const j = jitterOf(still, cfg);
      const m = motionOf(moving, cfg);
      const isDefault =
        minCutoff === DEFAULT_PIPELINE.filter.minCutoff && beta === DEFAULT_PIPELINE.filter.beta;
      rows.push([
        `${minCutoff}${isDefault ? ' ★' : ''}`,
        `${beta}${isDefault ? ' ★' : ''}`,
        f1(j.filtered),
        `${m.lag} ms`,
        f1(m.err),
      ]);
    }
  }
  return table(['minCutoff', 'beta', 'Jitter at rest', 'Lag @700/s', 'Mean error @700/s'], rows);
}

// ---- 4. gesture robustness vs a naive detector ---------------------------------------------

function benchFalseStrokes(): string {
  const minutes = 1;
  const hover = (ratio: number, seed: number, noise = { imagePx: 1.5, worldM: 0.002 }) =>
    new ScenarioBuilder({ seed, noise })
      .at(CENTRE)
      .setPinch(pinchForRatio(ratio))
      .wander(minutes * 60_000, 150)
      .build();
  const rows = [
    ['Relaxed open hand (ratio 0.80)', 0.8],
    ['Half-closed hand (ratio 0.50)', 0.5],
    ['Borderline (ratio 0.42)', 0.42],
    ['Borderline (ratio 0.40)', 0.4],
  ].map(([name, ratio]) => {
    let ours = 0;
    let naive = 0;
    const seeds = [1, 2, 3, 4, 5];
    for (const seed of seeds) {
      const s = hover(ratio as number, seed);
      ours += runFrames(s.frames).strokes.length;
      naive += naiveStrokeCount(s.frames);
    }
    const per = (n: number) => f1(n / (seeds.length * minutes));
    return [name as string, per(ours), per(naive)];
  });
  return table(
    [
      '5 × 1 min of hovering, no pinch intended',
      'This pipeline (strokes/min)',
      'Naive threshold (strokes/min)',
    ],
    rows,
  );
}

function benchDropouts(): string {
  const square: Vec2[] = [
    { x: 700, y: 300 },
    { x: 1200, y: 300 },
    { x: 1200, y: 700 },
    { x: 700, y: 700 },
    { x: 700, y: 300 },
  ];
  const cases = [
    ['1 frame misread as open', 'open', 1],
    ['2 frames misread as open', 'open', 2],
    ['Hand lost for 3 frames (100 ms)', 'lost', 3],
    ['Hand lost for 5 frames (167 ms)', 'lost', 5],
  ] as const;
  const rows = cases.map(([name, kind, frames]) => {
    let ours = 0;
    let naive = 0;
    let intended = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const b = new ScenarioBuilder({ seed }).at({ x: 650, y: 250 });
      b.moveTo(square[0]!, 250).pinchTo(1).hold(60).path(square.slice(1, 3), 700);
      b.glitch(kind, frames).path(square.slice(3), 700).hold(60).pinchTo(0).hold(150);
      const s = b.build();
      intended += intendedStrokes(s.truth);
      ours += runFrames(s.frames).strokes.length;
      naive += naiveStrokeCount(s.frames);
    }
    return [name, f2(ours / intended), f2(naive / intended)];
  });
  return table(
    ['Glitch mid-stroke (20 seeds)', 'This pipeline (strokes per intended)', 'Naive'],
    rows,
  );
}

// ---- 5. compute cost -----------------------------------------------------------------------

function benchCost(): string {
  const { frames } = buildDemoScenario();
  const pipelineTimes: number[] = [];
  const fullTimes: number[] = [];
  for (let rep = 0; rep < 20; rep++) {
    const p = new GesturePipeline();
    for (const f of frames) {
      const t0 = performance.now();
      p.process(f);
      pipelineTimes.push((performance.now() - t0) * 1000);
    }
    const t0 = performance.now();
    runFrames(frames);
    fullTimes.push(((performance.now() - t0) * 1000) / frames.length);
  }
  const us = (v: number) => `${v.toFixed(1)} µs`;
  return table(
    ['Per frame', 'p50', 'p95', 'p99'],
    [
      [
        'Pipeline (geometry + mapping + 1€ + state machine)',
        us(percentile(pipelineTimes, 50)),
        us(percentile(pipelineTimes, 95)),
        us(percentile(pipelineTimes, 99)),
      ],
      [
        'Pipeline + air controller + board store (mean of 20 runs)',
        us(percentile(fullTimes, 50)),
        us(percentile(fullTimes, 95)),
        '—',
      ],
    ],
  );
}

// ---- report --------------------------------------------------------------------------------

const cpu = os.cpus()[0]?.model.trim() ?? 'unknown CPU';
const sections: [string, () => string, string][] = [
  [
    'Jitter with the hand held still',
    benchJitter,
    'RMS distance from the mean position, board units, after a 0.5 s warm-up.',
  ],
  [
    'Lag and error while moving',
    benchLag,
    'Hand tracing a 250-unit circle. Lag = time shift that best aligns the pointer with the true path (cross-correlation).',
  ],
  [
    '1€ filter tuning (★ = default)',
    benchSweep,
    'The jitter/lag trade-off. Lower minCutoff = steadier but laggier; higher beta = less lag when moving fast.',
  ],
  [
    'False strokes while hovering',
    benchFalseStrokes,
    'Naive = one threshold (0.375) on the same pinch ratio, no hysteresis, no debounce.',
  ],
  [
    'Strokes broken by tracking glitches',
    benchDropouts,
    '1.00 = every intended stroke drawn as exactly one stroke.',
  ],
  ['Compute cost', benchCost, 'Node, single thread, over the 13-stroke demo session.'],
];

const out: string[] = [
  `# Gesture pipeline benchmark`,
  '',
  `${new Date().toISOString().slice(0, 10)} · Node ${process.version} · ${cpu} · synthetic fixtures (30 fps)`,
];
for (const [title, fn, note] of sections) {
  const t0 = performance.now();
  const body = fn();
  out.push('', `## ${title}`, '', `_${note}_`, '', body);
  process.stderr.write(`  ${title}: ${(performance.now() - t0).toFixed(0)} ms\n`);
}
process.stdout.write(`${out.join('\n')}\n`);
