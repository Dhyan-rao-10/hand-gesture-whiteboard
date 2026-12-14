/**
 * `npm run fixtures`: runs every recorded session in src/fixtures/recorded/ through the input
 * pipeline and prints what it produced, next to what the file says it should produce.
 *
 * Try other thresholds without editing code:
 *   npm run fixtures -- --enter 0.32 --exit 0.47
 *   npm run fixtures -- --sensitivity 4 --smoothing 2
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { settingsToPipeline, DEFAULT_SETTINGS } from '../src/app/settings';
import { evaluateSession } from '../src/fixtures/evaluate';
import type { PipelineConfig } from '../src/input/config';
import { decodeSession, sessionExpectations } from '../src/vision/session';

const dir = join(import.meta.dirname, '..', 'src', 'fixtures', 'recorded');

const { values } = parseArgs({
  options: {
    enter: { type: 'string' },
    exit: { type: 'string' },
    sensitivity: { type: 'string' },
    smoothing: { type: 'string' },
  },
});

let config: PipelineConfig = settingsToPipeline({
  ...DEFAULT_SETTINGS,
  sensitivity: values.sensitivity ? Number(values.sensitivity) : DEFAULT_SETTINGS.sensitivity,
  smoothing: values.smoothing ? Number(values.smoothing) : DEFAULT_SETTINGS.smoothing,
});
if (values.enter || values.exit) {
  config = {
    ...config,
    gesture: {
      ...config.gesture,
      pinchEnter: values.enter ? Number(values.enter) : config.gesture.pinchEnter,
      pinchExit: values.exit ? Number(values.exit) : config.gesture.pinchExit,
    },
  };
}

const files = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort();

console.log(
  `Pinch enter/exit: ${config.gesture.pinchEnter} / ${config.gesture.pinchExit} · 1€ minCutoff ${config.filter.minCutoff}\n`,
);
if (files.length === 0) {
  console.log(`No recordings in ${relative(process.cwd(), dir)}. See the README there.`);
  process.exit(0);
}

const rows: string[][] = [];
let failures = 0;
for (const f of files) {
  const data: unknown = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  let frames;
  try {
    frames = decodeSession(data);
  } catch (err) {
    rows.push([f, `invalid: ${(err as Error).message}`, '', '', '', '', '']);
    failures++;
    continue;
  }
  const r = evaluateSession(frames, config);
  const want = sessionExpectations(data)?.strokes;
  const ok = want === undefined ? '–' : r.strokes === want ? '✓' : '✗';
  if (ok === '✗') failures++;
  rows.push([
    f,
    `${r.durationS.toFixed(1)} s`,
    `${Math.round(r.handShare * 100)}%`,
    String(r.strokes),
    want === undefined ? '–' : String(want),
    ok,
    r.pinch
      ? `${r.pinch.p5.toFixed(2)} / ${r.pinch.p25.toFixed(2)} / ${r.pinch.p50.toFixed(2)}`
      : '–',
  ]);
}

const headers = ['File', 'Length', 'Hand', 'Strokes', 'Expected', 'OK', 'Pinch p5/p25/p50'];
const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
const line = (r: string[]) => r.map((c, i) => c.padEnd(widths[i]!)).join('  ');
console.log(line(headers));
console.log(widths.map((w) => '-'.repeat(w)).join('  '));
for (const r of rows) console.log(line(r));
process.exitCode = failures ? 1 : 0;
