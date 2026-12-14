import { describe, expect, test } from 'vitest';
import { runFrames } from '../fixtures/harness';
import { buildDemoScenario } from '../fixtures/demo';
import { decodeSession, encodeSession, SessionFormatError } from './session';

describe('session format', () => {
  test('round-trips frames within rounding precision', () => {
    const { frames } = buildDemoScenario();
    const decoded = decodeSession(JSON.parse(JSON.stringify(encodeSession(frames.slice(0, 50)))));
    expect(decoded).toHaveLength(50);
    const a = frames[10]!.hands[0]!;
    const b = decoded[10]!.hands[0]!;
    expect(b.handedness).toBe(a.handedness);
    for (let i = 0; i < 21; i++) {
      expect(b.landmarks[i]!.x).toBeCloseTo(a.landmarks[i]!.x, 4);
      expect(b.world![i]!.z).toBeCloseTo(a.world![i]!.z, 4);
    }
    // Timestamps are rebased to start at 0.
    expect(decoded[0]!.t).toBe(0);
  });

  test('a decoded session produces the same drawing as the original', () => {
    const { frames } = buildDemoScenario();
    const decoded = decodeSession(JSON.parse(JSON.stringify(encodeSession(frames))));
    expect(runFrames(decoded).strokes).toHaveLength(runFrames(frames).strokes.length);
  });

  test('rejects malformed files', () => {
    const bad: unknown[] = [
      null,
      {},
      { format: 'hand-session', version: 2, frames: [] },
      { format: 'hand-session', version: 1, width: 0, height: 480, frames: [] },
      {
        format: 'hand-session',
        version: 1,
        width: 640,
        height: 480,
        frames: [{ t: 0, hands: [{ h: 'R', s: 1, lm: [1, 2, 3] }] }],
      },
      {
        format: 'hand-session',
        version: 1,
        width: 640,
        height: 480,
        frames: [
          { t: 10, hands: [] },
          { t: 5, hands: [] },
        ],
      },
    ];
    for (const b of bad) expect(() => decodeSession(b)).toThrow(SessionFormatError);
  });
});
