import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ScenarioBuilder } from '../fixtures/scenario';
import { DEFAULT_POSE, pinchForRatio, synthHand } from '../fixtures/synthHand';
import { DEFAULT_ROI } from '../input/mapping';
import { decodeSession } from '../vision/session';
import type { HandFrame } from '../input/types';
import { StartError, type HandSource } from '../vision/source';
import { HAND_MISSING_MS, TOAST_MS, UNDO_TOAST_MS, WhiteboardEngine } from './engine';
import { SettingsStore } from './settings';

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

  test('stopping while the camera is still starting releases it', async () => {
    let finish!: () => void;
    const cam = new FakeCamera();
    cam.start = (onFrame) => {
      cam.onFrame = onFrame;
      return new Promise<void>((r) => (finish = r));
    };
    const stop = vi.spyOn(cam, 'stop');
    const e = new WhiteboardEngine(() => cam);
    const starting = e.startCamera();
    e.stop();
    finish();
    await starting;
    expect(e.getStatus().mode).toBe('idle');
    expect(stop).toHaveBeenCalledTimes(2); // once by stop(), once more when start resolved
    expect(cam.onFrame).toBeNull();
  });

  test('a start that fails after the user stopped reports nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let fail!: (e: Error) => void;
    const cam = new FakeCamera();
    cam.start = () => new Promise<void>((_r, reject) => (fail = reject));
    const e = new WhiteboardEngine(() => cam);
    const starting = e.startCamera();
    e.stop();
    fail(new StartError('camera-denied', 'late denial'));
    await starting;
    expect(e.getStatus()).toMatchObject({ mode: 'idle', error: null });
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

/** Pushes frames through a started fake camera, advancing the mocked clock with them. */
function feed(cam: FakeCamera, frames: readonly HandFrame[]) {
  const t0 = frames[0]?.t ?? 0;
  const base = clock;
  for (const f of frames) {
    clock = base + (f.t - t0);
    cam.onFrame!({ ...f, t: clock });
  }
}

describe('reach calibration', () => {
  /** A hand sweeping a box in the right half of the board, pinching all the while. */
  const sweepFrames = () =>
    new ScenarioBuilder({ seed: 4 })
      .at({ x: 1000, y: 200 })
      .setPinch(pinchForRatio(0.1))
      .path(
        [
          { x: 1800, y: 200 },
          { x: 1800, y: 800 },
          { x: 1000, y: 800 },
          { x: 1000, y: 200 },
        ],
        600,
      )
      .hold(2500)
      .build().frames;

  test('fits the region to the sweep, persists it, and draws nothing meanwhile', async () => {
    const cam = new FakeCamera();
    const settings = new SettingsStore(null);
    const e = new WhiteboardEngine(() => cam, { settings });
    expect(e.startCalibration()).toBe(false); // camera not running yet
    await e.startCamera();
    expect(e.startCalibration()).toBe(true);
    expect(e.getStatus().calibration).toBe(0);

    feed(cam, sweepFrames());
    expect(e.getStatus().calibration).toBeNull();
    const roi = settings.get().roi!;
    expect(roi).not.toBeNull();
    expect(roi.cx).toBeGreaterThan(DEFAULT_ROI.cx); // the sweep was on the user's right
    expect(e.pipeline.settings.roi).toEqual(roi); // applied to the live pipeline
    expect(e.getStatus().toast?.text).toMatch(/calibrated/i);
    // The hand was pinched the whole time, but calibration suppresses drawing.
    expect(e.store.getSnapshot().strokes).toHaveLength(0);
  });

  test('fails politely without a hand, and can be cancelled', async () => {
    const cam = new FakeCamera();
    const e = new WhiteboardEngine(() => cam);
    await e.startCamera();
    e.startCalibration();
    const empty = Array.from({ length: 200 }, (_, i) => ({
      t: i * 33,
      width: 640,
      height: 480,
      hands: [],
    }));
    feed(cam, empty);
    expect(e.getStatus().calibration).toBeNull();
    expect(e.settings.get().roi).toBeNull();
    expect(e.getStatus().toast?.text).toMatch(/try again/i);

    e.startCalibration();
    e.cancelCalibration();
    expect(e.getStatus().calibration).toBeNull();
  });
});

describe('session recording', () => {
  test('records camera frames and saves them as a decodable session file', async () => {
    const cam = new FakeCamera();
    const saved: { blob: Blob; name: string }[] = [];
    const e = new WhiteboardEngine(() => cam, {
      download: (blob, name) => saved.push({ blob, name }),
    });
    expect(e.startRecording()).toBe(false); // camera not running
    await e.startCamera();
    expect(e.startRecording()).toBe(true);
    const frames = new ScenarioBuilder({ seed: 2 })
      .at({ x: 500, y: 500 })
      .hold(1500)
      .build().frames;
    feed(cam, frames);
    expect(e.getStatus().recording).toBe(1);
    expect(e.stopRecording()).toBe(frames.length);
    expect(e.getStatus().recording).toBeNull();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.name).toMatch(/^hand-session-\d{8}-\d{6}\.json$/);
    const decoded = decodeSession(JSON.parse(await saved[0]!.blob.text()));
    expect(decoded).toHaveLength(frames.length);
    expect(decoded[0]!.hands[0]!.landmarks).toHaveLength(21);
  });

  test('stopping the camera saves a recording in progress', async () => {
    const cam = new FakeCamera();
    const download = vi.fn();
    const e = new WhiteboardEngine(() => cam, { download });
    await e.startCamera();
    e.startRecording();
    feed(cam, new ScenarioBuilder().hold(300).build().frames);
    e.stop();
    expect(download).toHaveBeenCalledTimes(1);
  });
});

describe('settings', () => {
  test('changing a setting reconfigures the live pipeline', () => {
    const e = new WhiteboardEngine(() => new FakeCamera());
    const before = e.pipeline.settings.gesture.pinchEnter;
    e.settings.update({ sensitivity: 5 });
    expect(e.pipeline.settings.gesture.pinchEnter).toBeGreaterThan(before);
    e.settings.update({ smoothing: 5 });
    expect(e.pipeline.settings.filter.minCutoff).toBeLessThan(0.5);
  });

  test('the camera factory sees the current settings (worker preference)', async () => {
    const factory = vi.fn(() => new FakeCamera());
    const e = new WhiteboardEngine(factory);
    e.settings.update({ worker: true });
    await e.startCamera();
    expect(factory).toHaveBeenCalledWith(expect.objectContaining({ worker: true }));
  });
});
