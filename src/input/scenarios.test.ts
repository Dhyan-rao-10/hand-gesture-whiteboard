import { describe, expect, test } from 'vitest';
import { rectCentre, TOOLBAR_BOUNDS, toolbarItem } from '../board/toolbarLayout';
import { buildDemoScenario } from '../fixtures/demo';
import {
  dist,
  firstPoint,
  intendedPaths,
  intendedStrokes,
  lastPoint,
  naiveStrokeCount,
  runFrames,
} from '../fixtures/harness';
import { ScenarioBuilder, type ScenarioOptions } from '../fixtures/scenario';
import { DEFAULT_POSE, pinchForRatio } from '../fixtures/synthHand';
import type { Vec2 } from './types';

/**
 * End-to-end gesture scenarios: synthetic landmark sequences replayed through the real
 * pipeline, air controller and board store. Each scenario is a known failure mode of naive
 * air-drawing implementations; the comments state the property being protected.
 */

const SQUARE: Vec2[] = [
  { x: 700, y: 300 },
  { x: 1200, y: 300 },
  { x: 1200, y: 700 },
  { x: 700, y: 700 },
  { x: 700, y: 300 },
];

function builder(opts: Partial<ScenarioOptions> = {}, seed = 1) {
  return new ScenarioBuilder({ seed, ...opts });
}

describe('false triggers while hovering', () => {
  test('10 s of relaxed hovering with jitter draws nothing', () => {
    const s = builder()
      .at({ x: 900, y: 500 })
      .setPinch(pinchForRatio(0.7))
      .wander(10_000, 200)
      .build();
    const r = runFrames(s.frames);
    expect(r.strokes).toHaveLength(0);
    expect(r.events.filter((e) => e.type === 'down')).toHaveLength(0);
  });

  test('hovering just outside the pinch threshold (ratio 0.40) draws nothing; a naive detector misfires', () => {
    // A half-closed hand sitting inside the hysteresis band (0.30–0.45) with realistic noise.
    const s = builder({ noise: { imagePx: 1.5, worldM: 0.002 } }, 7)
      .at({ x: 900, y: 500 })
      .setPinch(pinchForRatio(0.4))
      .wander(20_000, 150)
      .build();
    expect(runFrames(s.frames).strokes).toHaveLength(0);
    // The same frames through a single-threshold detector at the band's midpoint start
    // spurious strokes: this is the failure the hysteresis + debounce design prevents.
    expect(naiveStrokeCount(s.frames)).toBeGreaterThan(5);
  });

  test('a hand entering and leaving the frame repeatedly draws nothing', () => {
    const b = builder().at({ x: 600, y: 500 }).setPinch(pinchForRatio(0.8));
    for (let i = 0; i < 10; i++) b.hold(200).lose(150);
    expect(runFrames(b.build().frames).strokes).toHaveLength(0);
  });
});

describe('drawing', () => {
  test('one pinch traces one stroke that starts and ends where intended', () => {
    const s = builder().at({ x: 650, y: 250 }).stroke(SQUARE).build();
    const r = runFrames(s.frames);
    expect(intendedStrokes(s.truth)).toBe(1);
    expect(r.strokes).toHaveLength(1);
    const stroke = r.strokes[0]!;
    // Start/end within ~1.5% of the board width of the intended corner.
    expect(dist(firstPoint(stroke), SQUARE[0]!)).toBeLessThan(30);
    expect(dist(lastPoint(stroke), SQUARE[4]!)).toBeLessThan(30);
    expect(stroke.points.length / 2).toBeGreaterThan(40);
  });

  test('the drawn path stays close to the intended path (mean error < 12 units)', () => {
    const s = builder().at({ x: 650, y: 250 }).stroke(SQUARE, { speed: 500 }).build();
    const r = runFrames(s.frames);
    const path = intendedPaths(s.truth)[0]!;
    const pts = r.strokes[0]!.points;
    let total = 0;
    let n = 0;
    for (let i = 0; i < pts.length; i += 2) {
      const p = { x: pts[i]!, y: pts[i + 1]! };
      total += Math.min(...path.map((q) => dist(p, q)));
      n++;
    }
    expect(total / n).toBeLessThan(12);
  });

  test('a pinch without moving makes a dot', () => {
    const s = builder()
      .at({ x: 400, y: 400 })
      .stroke([{ x: 400, y: 400 }])
      .build();
    const r = runFrames(s.frames);
    expect(r.strokes).toHaveLength(1);
  });

  test('releasing the pinch does not leave a hook at the end of the stroke', () => {
    // While the fingers open, the pointer (their midpoint) drifts; those frames are trimmed.
    const end = { x: 1000, y: 500 };
    const s = builder()
      .at({ x: 600, y: 500 })
      .pinchTo(1)
      .hold(60)
      .path([end], 600)
      .pinchTo(0, 200)
      .hold(200)
      .build();
    const r = runFrames(s.frames);
    expect(r.strokes).toHaveLength(1);
    expect(dist(lastPoint(r.strokes[0]!), end)).toBeLessThan(25);
  });
});

describe('robustness to tracking glitches', () => {
  test.each([
    ['one frame misread as open', 'open', 1],
    ['two frames misread as open', 'open', 2],
    ['hand missing for 3 frames', 'lost', 3],
    ['hand missing for 5 frames', 'lost', 5],
  ] as const)('a stroke survives %s', (_name, kind, frames) => {
    const b = builder().at({ x: 650, y: 250 });
    b.moveTo(SQUARE[0]!, 250).pinchTo(1).hold(60).path(SQUARE.slice(1, 3), 700);
    b.glitch(kind, frames).path(SQUARE.slice(3), 700).hold(60).pinchTo(0);
    const s = b.build();
    expect(runFrames(s.frames).strokes).toHaveLength(1);
    // The naive detector breaks the stroke in two.
    expect(naiveStrokeCount(s.frames)).toBe(2);
  });

  test('a long tracking loss ends the stroke where the hand disappeared', () => {
    const b = builder().at({ x: 650, y: 250 });
    b.moveTo(SQUARE[0]!, 250).pinchTo(1).hold(60).path([SQUARE[1]!], 700).lose(600);
    b.at(SQUARE[2]!).hold(300).pinchTo(0);
    const r = runFrames(b.build().frames);
    // The stroke must not be bridged across the gap with a straight jump.
    expect(dist(lastPoint(r.strokes[0]!), SQUARE[1]!)).toBeLessThan(30);
    for (const s of r.strokes) {
      for (let i = 2; i + 1 < s.points.length; i += 2) {
        const jump = Math.hypot(
          s.points[i]! - s.points[i - 2]!,
          s.points[i + 1]! - s.points[i - 1]!,
        );
        expect(jump).toBeLessThan(150);
      }
    }
  });
});

describe('invariance', () => {
  const variants: [string, Partial<ScenarioOptions>][] = [
    ['left hand', { pose: { ...DEFAULT_POSE, handedness: 'Left' } }],
    ['small hand / far away (0.6x)', { pose: { ...DEFAULT_POSE, scale: 0.6 } }],
    ['large hand / close (1.6x)', { pose: { ...DEFAULT_POSE, scale: 1.6 } }],
    ['rolled +30°', { pose: { ...DEFAULT_POSE, roll: 0.52 } }],
    ['rolled -30°', { pose: { ...DEFAULT_POSE, roll: -0.52 } }],
    ['tilted 45°', { pose: { ...DEFAULT_POSE, tilt: 0.78 } }],
    ['16:9 camera', { camera: { width: 1280, height: 720, pxPerMetre: 2200 } }],
    ['noisy (2.5 px)', { noise: { imagePx: 2.5, worldM: 0.003 } }],
  ];

  test.each(variants)('%s: draws exactly one stroke and no false strokes', (_name, opts) => {
    const s = builder(opts, 11)
      .at({ x: 900, y: 500 })
      .setPinch(pinchForRatio(0.75))
      .wander(3000, 120)
      .stroke(SQUARE)
      .wander(3000, 120)
      .build();
    const r = runFrames(s.frames);
    expect(r.strokes).toHaveLength(1);
    expect(dist(firstPoint(r.strokes[0]!), SQUARE[0]!)).toBeLessThan(35);
  });
});

describe('hands-free toolbar', () => {
  test('pinching a toolbar button activates it instead of drawing', () => {
    const target = rectCentre(toolbarItem('eraser').rect);
    const s = builder().at({ x: 900, y: 600 }).moveTo(target, 500).stroke([target]).build();
    const r = runFrames(s.frames);
    expect(r.activations).toEqual(['eraser']);
    expect(r.strokes).toHaveLength(0);
    expect(r.store.getSnapshot().tool).toBe('eraser');
  });

  test('sliding off a button before releasing cancels the click', () => {
    const target = rectCentre(toolbarItem('clear').rect);
    const s = builder()
      .at(target)
      .pinchTo(1)
      .hold(100)
      .moveTo({ x: target.x, y: 600 }, 300)
      .pinchTo(0)
      .build();
    const r = runFrames(s.frames);
    expect(r.activations).toEqual([]);
  });

  test('a stroke that passes over the toolbar does not press anything', () => {
    const y = TOOLBAR_BOUNDS.y + TOOLBAR_BOUNDS.h / 2;
    const s = builder()
      .at({ x: 300, y: 600 })
      .stroke([
        { x: 300, y: 600 },
        { x: TOOLBAR_BOUNDS.x + 40, y },
        { x: TOOLBAR_BOUNDS.x + TOOLBAR_BOUNDS.w - 40, y },
        { x: 1700, y: 600 },
      ])
      .build();
    const r = runFrames(s.frames);
    expect(r.activations).toEqual([]);
    expect(r.strokes).toHaveLength(1);
  });

  test('the eraser removes a stroke as one undoable step', () => {
    const b = builder().at({ x: 650, y: 250 }).stroke(SQUARE);
    b.stroke([rectCentre(toolbarItem('eraser').rect)]);
    b.stroke([
      { x: 600, y: 500 },
      { x: 800, y: 500 },
    ]);
    const r = runFrames(b.build().frames);
    expect(r.activations).toEqual(['eraser']);
    expect(r.strokes).toHaveLength(0);
    r.store.undo();
    expect(r.store.getSnapshot().strokes).toHaveLength(1);
  });
});

describe('demo session', () => {
  test('draws the expected 13 strokes and makes 3 hands-free colour changes', () => {
    const r = runFrames(buildDemoScenario().frames);
    expect(r.strokes).toHaveLength(13);
    expect(r.activations).toEqual(['color:#ea580c', 'color:#16a34a', 'color:#2563eb']);
  });
});
