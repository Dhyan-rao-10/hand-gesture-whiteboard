import { describe, expect, test } from 'vitest';
import { DEFAULT_GESTURE, type GestureConfig } from './config';
import { GestureMachine, type GestureEvent } from './gestureMachine';

const C: GestureConfig = {
  pinchEnter: 0.3,
  pinchExit: 0.45,
  pressConfirmMs: 30,
  releaseConfirmMs: 80,
  lostGraceMs: 200,
};
const DT = 1000 / 30;
const OPEN = 1.0;
const CLOSED = 0.15;
const BAND = 0.38; // inside the hysteresis band

/** Feeds a sequence of [pinch | null(=no hand)] values at 30 fps, moving x by 10 per frame. */
function feed(m: GestureMachine, seq: (number | null)[], t0 = 0): GestureEvent[] {
  const out: GestureEvent[] = [];
  seq.forEach((v, i) => {
    out.push(
      ...m.update({
        t: t0 + i * DT,
        present: v !== null,
        pinch: v ?? Infinity,
        point: { x: i * 10, y: 0 },
      }),
    );
  });
  return out;
}

const types = (ev: GestureEvent[]) => ev.map((e) => e.type);

describe('GestureMachine', () => {
  test('starts absent and becomes hover when a hand appears', () => {
    const m = new GestureMachine(C);
    expect(m.phase).toBe('absent');
    feed(m, [OPEN]);
    expect(m.phase).toBe('hover');
  });

  test('a press needs pressConfirmMs; the stroke is anchored where the pinch began', () => {
    const m = new GestureMachine(C);
    const ev = feed(m, [OPEN, CLOSED, CLOSED, CLOSED]);
    expect(types(ev)).toEqual(['down', 'move', 'move']);
    expect(ev[0]).toMatchObject({ type: 'down', point: { x: 10 } });
    expect(m.phase).toBe('pressing');
  });

  test('a one-frame pinch blip does not draw', () => {
    const m = new GestureMachine(C);
    expect(feed(m, [OPEN, CLOSED, OPEN, OPEN, CLOSED, OPEN])).toEqual([]);
  });

  test('pressConfirmMs = 0 presses on the first pinched frame', () => {
    const m = new GestureMachine({ ...C, pressConfirmMs: 0 });
    expect(types(feed(m, [OPEN, CLOSED]))).toEqual(['down']);
  });

  test('hysteresis: values inside the band neither start nor end a pinch', () => {
    const m = new GestureMachine(C);
    expect(feed(m, [OPEN, BAND, BAND, BAND, BAND])).toEqual([]);
    const m2 = new GestureMachine(C);
    const ev = feed(m2, [OPEN, CLOSED, CLOSED, BAND, BAND, BAND, BAND, BAND, BAND]);
    expect(types(ev).filter((t) => t === 'up')).toEqual([]);
    expect(m2.phase).toBe('pressing');
  });

  test('a release needs releaseConfirmMs, and the tail is trimmed', () => {
    const m = new GestureMachine(C);
    const ev = feed(m, [OPEN, CLOSED, CLOSED, CLOSED, OPEN, OPEN, OPEN, OPEN]);
    const up = ev.find((e) => e.type === 'up');
    expect(up).toMatchObject({ reason: 'release', point: { x: 30 } }); // last pinched frame
    // No move events were emitted for the frames while the fingers were opening.
    expect(ev.filter((e) => e.type === 'move').every((e) => e.point.x <= 30)).toBe(true);
    expect(m.phase).toBe('hover');
  });

  test('a short dropout mid-stroke is bridged and the held-back points are replayed', () => {
    const m = new GestureMachine(C);
    const ev = feed(m, [OPEN, CLOSED, CLOSED, OPEN, OPEN, CLOSED, CLOSED]);
    expect(types(ev)).not.toContain('up');
    const xs = ev.filter((e) => e.type === 'move').map((e) => e.point.x);
    expect(xs).toEqual([20, 30, 40, 50, 60]);
  });

  test('tracking loss within the grace period continues the stroke', () => {
    const m = new GestureMachine(C);
    const ev = feed(m, [OPEN, CLOSED, CLOSED, null, null, null, CLOSED, CLOSED]);
    expect(types(ev)).not.toContain('up');
    expect(m.phase).toBe('pressing');
  });

  test('tracking loss beyond the grace period ends the stroke where it was', () => {
    const m = new GestureMachine(C);
    const seq = [OPEN, CLOSED, CLOSED, ...Array(8).fill(null)];
    const ev = feed(m, seq);
    const up = ev.find((e) => e.type === 'up');
    expect(up).toMatchObject({ reason: 'lost', point: { x: 20 } });
    expect(m.phase).toBe('absent');
  });

  test('a hand returning open after a short loss ends the stroke', () => {
    const m = new GestureMachine(C);
    const ev = feed(m, [OPEN, CLOSED, CLOSED, null, OPEN]);
    expect(ev[ev.length - 1]).toMatchObject({ type: 'up', reason: 'release', point: { x: 20 } });
  });

  test('a hand returning pinched after the grace period starts a new stroke', () => {
    const m = new GestureMachine(C);
    const seq = [OPEN, CLOSED, CLOSED, ...Array(8).fill(null), CLOSED, CLOSED, CLOSED];
    expect(types(feed(m, seq)).filter((t) => t === 'down' || t === 'up')).toEqual([
      'down',
      'up',
      'down',
    ]);
  });

  test('losing the hand while a release is pending ends the stroke immediately', () => {
    const m = new GestureMachine(C);
    const ev = feed(m, [OPEN, CLOSED, CLOSED, OPEN, null]);
    expect(ev[ev.length - 1]).toMatchObject({ type: 'up', reason: 'release' });
    expect(m.phase).toBe('absent');
  });

  test('losing the hand during a pending press does not draw', () => {
    const m = new GestureMachine(C);
    expect(feed(m, [OPEN, CLOSED, null, null, null, null, null, null, null, null])).toEqual([]);
  });

  test('reset ends an active stroke and is a no-op otherwise', () => {
    const m = new GestureMachine(C);
    expect(m.reset(0)).toEqual([]);
    feed(m, [OPEN, CLOSED, CLOSED]);
    expect(m.reset(500)).toEqual([{ type: 'up', t: 500, point: { x: 20, y: 0 }, reason: 'reset' }]);
    expect(m.phase).toBe('absent');
  });

  test('every down is matched by exactly one up (random sequences)', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let run = 0; run < 50; run++) {
      const m = new GestureMachine(DEFAULT_GESTURE);
      const seq = Array.from({ length: 300 }, () => {
        const r = rand();
        return r < 0.08 ? null : r < 0.5 ? CLOSED : r < 0.7 ? BAND : OPEN;
      });
      const ev = [...feed(m, seq), ...m.reset(1e6)];
      let depth = 0;
      for (const e of ev) {
        if (e.type === 'down') depth++;
        if (e.type === 'up') depth--;
        if (e.type === 'move') expect(depth).toBe(1);
        expect(depth === 0 || depth === 1).toBe(true);
      }
      expect(depth).toBe(0);
    }
  });
});
