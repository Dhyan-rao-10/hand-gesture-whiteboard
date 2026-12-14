import { describe, expect, test } from 'vitest';
import { decodeSession, encodeSession, sessionExpectations } from '../vision/session';
import { buildDemoScenario } from './demo';
import { evaluateSession } from './evaluate';

/**
 * Real recordings (made with the in-app recorder) live in ./recorded/*.json. Each one is run
 * through the app's input path; if the file has an `expect` block, it is enforced. This is
 * how threshold changes get checked against real hands, not just synthetic ones.
 */
const recorded = import.meta.glob<unknown>('./recorded/*.json', { eager: true, import: 'default' });
const files = Object.entries(recorded);

describe.skipIf(files.length === 0)('recorded sessions', () => {
  test.each(files)('%s', (_path, data) => {
    const report = evaluateSession(decodeSession(data));
    expect(report.downs).toBe(report.ups);
    const want = sessionExpectations(data);
    if (want?.strokes !== undefined) expect(report.strokes).toBe(want.strokes);
  });
});

describe('evaluateSession', () => {
  test('summarises a session (here, the synthetic demo after an encode/decode round trip)', () => {
    const file = { ...encodeSession(buildDemoScenario().frames), expect: { strokes: 13 } };
    const data: unknown = JSON.parse(JSON.stringify(file));
    const report = evaluateSession(decodeSession(data));
    expect(report.strokes).toBe(sessionExpectations(data)?.strokes);
    expect(report.activations).toBe(3);
    expect(report.downs).toBe(report.ups);
    expect(report.handShare).toBe(1);
    expect(report.durationS).toBeGreaterThan(10);
    expect(report.pinch!.p5).toBeLessThan(0.3); // pinched part of the time
    expect(report.pinch!.p50).toBeGreaterThan(0.45); // open most of the time
  });

  test('handles an empty session', () => {
    expect(evaluateSession([])).toMatchObject({ frames: 0, strokes: 0, pinch: null });
  });
});
