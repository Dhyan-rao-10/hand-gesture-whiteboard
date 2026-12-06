import { describe, expect, test } from 'vitest';
import { toSvg } from './export';
import { pathToSvgD, strokePath, tracePath, type PathSink } from './path';
import {
  eraserHitsStroke,
  makeStroke,
  pointSegmentDistance,
  segmentSegmentDistance,
} from './stroke';
import { hitTestToolbar, rectCentre, TOOLBAR_ITEMS } from './toolbarLayout';

describe('segment geometry', () => {
  test('point to segment distance', () => {
    expect(pointSegmentDistance({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(pointSegmentDistance({ x: -4, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
    // Degenerate segment.
    expect(pointSegmentDistance({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toBe(5);
  });

  test('crossing segments are at distance 0; parallel ones at their gap', () => {
    const o = { x: 0, y: 0 };
    expect(segmentSegmentDistance(o, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(0);
    expect(segmentSegmentDistance(o, { x: 10, y: 0 }, { x: 0, y: 4 }, { x: 10, y: 4 })).toBeCloseTo(
      4,
    );
  });

  test('eraser hit test uses bounds rejection and the stroke width', () => {
    const s = makeStroke('a', '#000', 10, [0, 0, 100, 0, 100, 100]);
    expect(s.bounds).toEqual({ x0: 0, y0: 0, x1: 100, y1: 100 });
    expect(eraserHitsStroke({ x: 50, y: 20 }, { x: 50, y: 20 }, 14, s)).toBe(false);
    expect(eraserHitsStroke({ x: 50, y: 18 }, { x: 50, y: 18 }, 14, s)).toBe(true);
    expect(eraserHitsStroke({ x: 500, y: 500 }, { x: 600, y: 600 }, 14, s)).toBe(false);
    // A fast eraser swipe that jumps across the stroke between frames still hits it.
    expect(eraserHitsStroke({ x: 50, y: -200 }, { x: 50, y: 200 }, 1, s)).toBe(true);
  });

  test('a single-point stroke (a dot) can be erased', () => {
    const dot = makeStroke('d', '#000', 8, [10, 10]);
    expect(eraserHitsStroke({ x: 20, y: 10 }, { x: 20, y: 10 }, 7, dot)).toBe(true);
    expect(eraserHitsStroke({ x: 30, y: 10 }, { x: 30, y: 10 }, 7, dot)).toBe(false);
  });
});

describe('strokePath', () => {
  test('empty, dot, line', () => {
    expect(strokePath([])).toEqual([]);
    expect(strokePath([5, 5])).toEqual([
      { op: 'M', x: 5, y: 5 },
      { op: 'L', x: 5, y: 5 },
    ]);
    expect(strokePath([0, 0, 10, 0])).toEqual([
      { op: 'M', x: 0, y: 0 },
      { op: 'L', x: 10, y: 0 },
    ]);
  });

  test('curves pass through midpoints, starting and ending at the real endpoints', () => {
    const cmds = strokePath([0, 0, 10, 0, 10, 10, 0, 10]);
    expect(cmds[0]).toEqual({ op: 'M', x: 0, y: 0 });
    expect(cmds[1]).toEqual({ op: 'Q', cx: 10, cy: 0, x: 10, y: 5 });
    expect(cmds[2]).toEqual({ op: 'Q', cx: 10, cy: 10, x: 5, y: 10 });
    expect(cmds[3]).toEqual({ op: 'L', x: 0, y: 10 });
  });

  test('SVG path data and canvas tracing agree', () => {
    const cmds = strokePath([0, 0, 10, 0, 10, 10]);
    expect(pathToSvgD(cmds)).toBe('M0 0Q10 0 10 5L10 10');
    const calls: string[] = [];
    const sink: PathSink = {
      beginPath: () => calls.push('begin'),
      moveTo: (x, y) => calls.push(`M${x},${y}`),
      lineTo: (x, y) => calls.push(`L${x},${y}`),
      quadraticCurveTo: (cx, cy, x, y) => calls.push(`Q${cx},${cy},${x},${y}`),
    };
    tracePath(sink, cmds);
    expect(calls).toEqual(['begin', 'M0,0', 'Q10,0,10,5', 'L10,10']);
  });
});

describe('toSvg', () => {
  test('produces a standalone SVG with a background and one path per stroke', () => {
    const svg = toSvg(
      [makeStroke('a', '#123456', 8, [0, 0, 10, 10]), makeStroke('b', '#abcdef', 4, [5, 5])],
      { width: 1920, height: 1080 },
      '#ffffff',
    );
    expect(svg).toContain('viewBox="0 0 1920 1080"');
    expect(svg).toContain('<rect width="100%" height="100%" fill="#ffffff"/>');
    expect(svg.match(/<path /g)).toHaveLength(2);
    expect(svg).toContain('stroke="#123456" stroke-width="8"');
  });

  test('escapes attribute values', () => {
    const svg = toSvg([makeStroke('a', '"><script>', 8, [0, 0])], { width: 10, height: 10 });
    expect(svg).not.toContain('<script>');
  });
});

describe('toolbar layout', () => {
  test('buttons do not overlap and their padded hit areas are unambiguous', () => {
    for (const item of TOOLBAR_ITEMS) {
      expect(hitTestToolbar(rectCentre(item.rect))?.id).toBe(item.id);
    }
    const sorted = [...TOOLBAR_ITEMS].sort((a, b) => a.rect.x - b.rect.x);
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i]!.rect.x - (sorted[i - 1]!.rect.x + sorted[i - 1]!.rect.w);
      expect(gap).toBeGreaterThan(2 * 5); // 2 × hit padding
    }
  });

  test('points away from the toolbar hit nothing', () => {
    expect(hitTestToolbar({ x: 960, y: 400 })).toBeNull();
  });
});
