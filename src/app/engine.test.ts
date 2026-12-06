import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_POSE, synthHand } from '../fixtures/synthHand';
import type { HandFrame } from '../input/types';
import { StartError, type HandSource } from '../vision/source';
import { HAND_MISSING_MS, TOAST_MS, UNDO_TOAST_MS, WhiteboardEngine } from './engine';

/** A camera stand-in whose frames the test pushes by hand. */
class FakeCamera implements HandSource {
  readonly kind = 'camera' as const;
  delegate = 'GPU' as const;
  onFrame: ((f: HandFrame) => void) | null = null;
  constructor(private readonly failWith?: Error) {}
  start(onFrame: (f: HandFrame) => void): Promise<void> {
    if (this.failWith) return Promise.reject(this.failWith);
    this.onFrame = onFrame;
    return Promise.resolve();
  }
  stop(): void {
    this.onFrame = null;
  }
}

function draw(engine: WhiteboardEngine, y = 100) {
  engine.pointerDown({ x: 100, y });
  engine.pointerMove({ x: 300, y });
  engine.pointerUp({ x: 400, y });
}

let clock = 0;
beforeEach(() => {
  clock = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});
afterEach(() => vi.useRealTimers());

describe('toasts', () => {
  test('clearing offers an undo that restores the strokes', () => {
    const e = new WhiteboardEngine(() => new FakeCamera());
    draw(e);
    draw(e, 200);
    e.store.clear();
    expect(e.getStatus().toast).toMatchObject({ text: 'Cleared 2 strokes', undo: true });
    e.undoToast();
    expect(e.store.getSnapshot().strokes).toHaveLength(2);
    expect(e.getStatus().toast).toBeNull();
  });

  test('the undo offer is withdrawn once the board changes again', () => {
    const e = new WhiteboardEngine(() => new FakeCamera());
    draw(e);
    e.store.activate('clear');
    expect(e.getStatus().toast?.undo).toBe(true);
    draw(e, 300);
    expect(e.getStatus().toast).toBeNull();
    // A late click on the stale toast must not undo the new stroke.
    e.undoToast();
    expect(e.store.getSnapshot().strokes).toHaveLength(1);
  });

  test('toasts hide themselves', () => {
    vi.useFakeTimers();
    const e = new WhiteboardEngine(() => new FakeCamera());
    e.showToast('Hello');
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(e.getStatus().toast?.text).toBe('Hello');
    vi.advanceTimersByTime(1);
    expect(e.getStatus().toast).toBeNull();
    // Undo offers stay up longer.
    e.showToast('Cleared', true);
    vi.advanceTimersByTime(UNDO_TOAST_MS - 1);
    expect(e.getStatus().toast?.text).toBe('Cleared');
    vi.advanceTimersByTime(1);
    expect(e.getStatus().toast).toBeNull();
  });
});

describe('camera start', () => {
  test('a denied camera ends in the idle state with a typed error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const denied = new StartError('camera-denied', 'Camera permission denied');
    const e = new WhiteboardEngine(() => new FakeCamera(denied));
    const start = e.startCamera();
    expect(e.getStatus().mode).toBe('starting');
    await start;
    expect(e.getStatus()).toMatchObject({ mode: 'idle', error: { kind: 'camera-denied' } });
    e.clearError();
    expect(e.getStatus().error).toBeNull();
  });

  test('unexpected errors are reported as unknown', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const e = new WhiteboardEngine(() => new FakeCamera(new TypeError('boom')));
    await e.startCamera();
    expect(e.getStatus().error).toEqual({ kind: 'unknown', message: 'boom' });
  });

  test('says so when no hand has been seen for a while, and stops once one appears', async () => {
    const cam = new FakeCamera();
    const e = new WhiteboardEngine(() => cam);
    await e.startCamera();
    expect(e.getStatus()).toMatchObject({ mode: 'camera', delegate: 'GPU', handMissing: false });
    const empty = (): HandFrame => ({ t: clock, width: 640, height: 480, hands: [] });

    clock += HAND_MISSING_MS - 100;
    cam.onFrame!(empty());
    expect(e.getStatus().handMissing).toBe(false);
    clock += 200;
    cam.onFrame!(empty());
    expect(e.getStatus().handMissing).toBe(true);

    clock += 33;
    cam.onFrame!({
      t: clock,
      width: 640,
      height: 480,
      hands: [synthHand({ x: 0.5, y: 0.6 }, DEFAULT_POSE)],
    });
    expect(e.getStatus().handMissing).toBe(false);

    e.stop();
    expect(e.getStatus()).toMatchObject({ mode: 'idle', handMissing: false, lowLight: false });
  });
});
