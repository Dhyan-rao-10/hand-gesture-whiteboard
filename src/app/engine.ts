import { AirController } from '../board/airController';
import { downloadBlob, timestampedName, toPngBlob, toSvg } from '../board/export';
import { BoardRenderer, type CursorView } from '../board/renderer';
import { BoardStore } from '../board/store';
import type { ToolbarItemId } from '../board/toolbarLayout';
import { ReachCalibrator } from '../input/calibration';
import { BOARD } from '../input/config';
import type { GesturePhase } from '../input/gestureMachine';
import { GesturePipeline, type PipelineOutput } from '../input/pipeline';
import type { HandFrame, Vec2 } from '../input/types';
import type { InferenceMode } from '../vision/inference';
import type { Delegate } from '../vision/landmarker';
import { LowLightDetector, LumaSampler } from '../vision/lighting';
import { encodeSession } from '../vision/session';
import { StartError, type HandSource, type StartErrorKind } from '../vision/source';
import { EMPTY_PERF, RollingSamples, type PerfStats } from './perf';
import { drawPreview } from './preview';
import { settingsToPipeline, SettingsStore, type Settings } from './settings';

export type EngineMode = 'idle' | 'starting' | 'camera' | 'replay';

/** A short-lived message. `undo` offers to undo the action that caused it. */
export interface Toast {
  id: number;
  text: string;
  undo?: boolean;
}

/** How long the camera can see no hand before the UI explains what to do. */
export const HAND_MISSING_MS = 2500;
/** Toast lifetimes: an Undo offer stays longer, since reaching for it by hand takes a moment. */
export const TOAST_MS = 4000;
export const UNDO_TOAST_MS = 10_000;
/** Recordings stop by themselves after this long (about 4 MB of JSON). */
export const MAX_RECORDING_MS = 120_000;

export type ReplayKind = 'demo' | 'session';

export interface EngineStatus {
  mode: EngineMode;
  error: { kind: StartErrorKind; message: string } | null;
  phase: GesturePhase;
  hovered: ToolbarItemId | null;
  pressed: ToolbarItemId | null;
  /** Set when a replay has played to the end (cleared when anything else starts). */
  replayFinished: boolean;
  /** What is (or was last) replaying. */
  replayKind: ReplayKind | null;
  /** Which MediaPipe delegate is running (camera mode only). */
  delegate: Delegate | null;
  /** Where inference runs (camera mode only). */
  inference: InferenceMode | null;
  /** Camera mode: no hand seen for HAND_MISSING_MS. */
  handMissing: boolean;
  /** Camera mode: the picture is too dark for reliable tracking. */
  lowLight: boolean;
  toast: Toast | null;
  /** Reach calibration progress (0–1) while it runs, else null. */
  calibration: number | null;
  /** Whole seconds recorded while a recording runs, else null. */
  recording: number | null;
}

const INITIAL_STATUS: EngineStatus = {
  mode: 'idle',
  error: null,
  phase: 'absent',
  hovered: null,
  pressed: null,
  replayFinished: false,
  replayKind: null,
  delegate: null,
  inference: null,
  handMissing: false,
  lowLight: false,
  toast: null,
  calibration: null,
  recording: null,
};

/** Factory for the camera source, injectable so tests can stub it. */
export type CameraFactory = (settings: Settings) => HandSource & {
  video?: HTMLVideoElement;
  delegate?: Delegate | null;
  inference?: InferenceMode | null;
};

export interface EngineOptions {
  /** Persisted settings (default: in-memory only). */
  settings?: SettingsStore;
  /** Saves a file (default: browser download). Injectable for tests. */
  download?: (blob: Blob, name: string) => void;
}

/**
 * The imperative core of the app, outside React. It owns the input pipeline, the board store,
 * the renderer and the active hand source, and runs the animation-frame loop. React only
 * subscribes to the slow-changing `status`, `perf` and board snapshot.
 */
export class WhiteboardEngine {
  readonly store: BoardStore;
  readonly pipeline: GesturePipeline;
  readonly air: AirController;
  readonly settings: SettingsStore;
  private readonly download: (blob: Blob, name: string) => void;

  private renderer: BoardRenderer | null = null;
  private preview: HTMLCanvasElement | null = null;
  private source: (HandSource & { video?: HTMLVideoElement }) | null = null;
  private raf = 0;
  private lastLiveVersion = -1;
  private cursorDirty = true;
  private lastOutput: PipelineOutput | null = null;
  private lastFrame: HandFrame | null = null;
  private frameListeners = new Set<(f: HandFrame) => void>();

  private status: EngineStatus = INITIAL_STATUS;
  private statusListeners = new Set<() => void>();

  private perf: PerfStats = EMPTY_PERF;
  private perfListeners = new Set<() => void>();
  private readonly inference = new RollingSamples();
  private readonly latency = new RollingSamples();
  private readonly pipelineCost = new RollingSamples();
  private recentFrames: number[] = [];
  private pendingFrameTimes: number[] = [];
  private longTaskTimes: number[] = [];
  private perfTimer: ReturnType<typeof setInterval> | null = null;
  private longTaskObserver: PerformanceObserver | null = null;

  private lastHandAt = 0;
  private lastLumaAt = 0;
  private readonly luma = new LumaSampler();
  private readonly lowLight = new LowLightDetector();

  private toastSeq = 0;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  /** Board version right after the action a toast offers to undo. */
  private toastVersion = -1;

  private calibrator: ReachCalibrator | null = null;
  private recorded: HandFrame[] | null = null;
  private recordStart = 0;

  constructor(
    private readonly cameraFactory: CameraFactory,
    options: EngineOptions = {},
  ) {
    this.settings = options.settings ?? new SettingsStore(null);
    this.download = options.download ?? downloadBlob;
    this.store = new BoardStore({
      onSave: () => void this.savePng(),
      onCleared: (n) => this.showToast(`Cleared ${n} stroke${n === 1 ? '' : 's'}`, true),
    });
    this.pipeline = new GesturePipeline(settingsToPipeline(this.settings.get()));
    this.settings.subscribe(() => this.pipeline.configure(settingsToPipeline(this.settings.get())));
    this.air = new AirController(this.store);
    // An "Undo" offer goes stale as soon as the board changes again: undo would then undo
    // something else.
    this.store.subscribe(() => {
      if (this.status.toast?.undo && this.store.getSnapshot().version !== this.toastVersion) {
        this.dismissToast();
      }
    });
  }

  // ---- subscriptions ------------------------------------------------------------------------

  subscribeStatus = (l: () => void) => {
    this.statusListeners.add(l);
    return () => this.statusListeners.delete(l);
  };
  getStatus = () => this.status;

  subscribePerf = (l: () => void) => {
    this.perfListeners.add(l);
    return () => this.perfListeners.delete(l);
  };
  getPerf = () => this.perf;

  /** Raw frames, e.g. for the recorder. */
  onFrame(l: (f: HandFrame) => void): () => void {
    this.frameListeners.add(l);
    return () => this.frameListeners.delete(l);
  }

  private setStatus(patch: Partial<EngineStatus>): void {
    const next = { ...this.status, ...patch };
    const keys = Object.keys(patch) as (keyof EngineStatus)[];
    if (keys.every((k) => Object.is(next[k], this.status[k]))) return;
    this.status = next;
    for (const l of this.statusListeners) l();
  }

  get currentOutput(): PipelineOutput | null {
    return this.lastOutput;
  }

  // ---- view attachment ----------------------------------------------------------------------

  attachCanvases(ink: HTMLCanvasElement, live: HTMLCanvasElement): () => void {
    this.renderer = new BoardRenderer(ink, live, BOARD);
    this.lastLiveVersion = -1;
    this.startLoop();
    return () => {
      this.renderer = null;
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    };
  }

  attachPreview(canvas: HTMLCanvasElement | null): void {
    this.preview = canvas;
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.renderer?.resize(cssWidth, cssHeight, dpr);
    this.lastLiveVersion = -1;
  }

  private startLoop(): void {
    if (this.raf) return;
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      const r = this.renderer;
      if (!r) return;
      r.renderInk(this.store.getSnapshot().strokes, this.store.hiddenStrokes);
      if (this.store.liveVersion !== this.lastLiveVersion || this.cursorDirty) {
        this.lastLiveVersion = this.store.liveVersion;
        this.cursorDirty = false;
        r.renderLive(this.store.liveStroke, this.cursorView());
      }
      // Frame → ink latency: every frame processed since the last paint becomes visible with
      // this one. Measured with performance.now(), not the rAF timestamp: that is the start of
      // the rendering frame, which can predate a main-thread inference run in the same frame's
      // video-frame callback (the e2e suite caught this: 5 ms "latency" for 159 ms inference).
      const paintedAt = performance.now();
      for (const ft of this.pendingFrameTimes) this.latency.push(paintedAt - ft);
      this.pendingFrameTimes = [];
    };
    this.raf = requestAnimationFrame(tick);
  }

  private cursorView(): CursorView | null {
    const a = this.air.air;
    if (!a.pointer) return null;
    const snap = this.store.getSnapshot();
    return {
      point: a.pointer,
      phase: a.phase === 'pressing' ? 'pressing' : 'hover',
      tool: snap.tool,
      color: snap.color,
      width: this.store.penWidth,
    };
  }

  // ---- hand frames --------------------------------------------------------------------------

  private handleFrame = (frame: HandFrame): void => {
    const t0 = performance.now();
    const out = this.pipeline.process(frame);
    // While calibrating, the hand sweeps around freely: it must not draw or press anything.
    if (this.calibrator) this.air.handle(null, 'absent', []);
    else this.air.handle(out.pointer, out.phase, out.events);
    this.pipelineCost.push(performance.now() - t0);

    this.lastOutput = out;
    this.lastFrame = frame;
    this.cursorDirty = true;
    if (frame.timing) {
      if (frame.timing.inferenceMs !== undefined) this.inference.push(frame.timing.inferenceMs);
      this.pendingFrameTimes.push(frame.timing.frameTime);
    }
    const now = performance.now();
    this.recentFrames.push(now);

    const a = this.air.air;
    this.setStatus({ phase: out.phase, hovered: a.hovered, pressed: a.pressed });
    if (this.source?.kind === 'camera') this.checkConditions(now, out.present);
    if (this.calibrator) this.stepCalibration(frame, now);
    if (this.recorded) {
      this.recorded.push({
        t: frame.t,
        width: frame.width,
        height: frame.height,
        hands: frame.hands,
      });
      const elapsed = now - this.recordStart;
      this.setStatus({ recording: Math.floor(elapsed / 1000) });
      if (elapsed >= MAX_RECORDING_MS) this.stopRecording();
    }
    if (this.preview) {
      drawPreview(this.preview, {
        video: this.source?.video ?? null,
        frame,
        output: out,
        roi: this.pipeline.settings.roi,
        board: BOARD,
        pinchEnter: this.pipeline.settings.gesture.pinchEnter,
        pinchExit: this.pipeline.settings.gesture.pinchExit,
      });
    }
    for (const l of this.frameListeners) l(frame);
  };

  /** Camera-only hints: "no hand for a while" and "too dark". */
  private checkConditions(now: number, handPresent: boolean): void {
    if (handPresent) this.lastHandAt = now;
    const video = this.source?.video;
    let lowLight = this.lowLight.isLow;
    if (video && now - this.lastLumaAt >= 1000) {
      this.lastLumaAt = now;
      const l = this.luma.sample(video);
      if (l !== null) lowLight = this.lowLight.update(l);
    }
    this.setStatus({ handMissing: now - this.lastHandAt > HAND_MISSING_MS, lowLight });
  }

  // ---- reach calibration --------------------------------------------------------------------

  /** Starts a reach calibration (camera mode only). Returns false if it can't start. */
  startCalibration(): boolean {
    if (this.status.mode !== 'camera') return false;
    this.endGesture();
    this.calibrator = new ReachCalibrator(performance.now());
    this.setStatus({ calibration: 0 });
    return true;
  }

  cancelCalibration(): void {
    if (!this.calibrator) return;
    this.calibrator = null;
    this.endGesture(false);
    this.setStatus({ calibration: null });
  }

  private stepCalibration(frame: HandFrame, now: number): void {
    const c = this.calibrator!;
    c.add(frame);
    if (!c.isDone(now)) {
      this.setStatus({ calibration: Math.floor(c.progress(now) * 20) / 20 });
      return;
    }
    const roi = c.result(BOARD.width / BOARD.height);
    this.cancelCalibration();
    if (roi) {
      this.settings.update({ roi });
      this.showToast('Reach calibrated: the board now maps to the area you swept.');
    } else {
      this.showToast("Calibration didn't see your hand for long enough. Try again.");
    }
  }

  /** Ends any gesture in progress. With `commit` false, a stroke in progress is discarded. */
  private endGesture(commit = true): void {
    const t = this.lastFrame ? this.lastFrame.t + 1 : performance.now();
    const events = this.pipeline.reset(t);
    if (commit) this.air.handle(null, 'absent', events);
    else this.store.cancel();
    this.air.reset();
    this.cursorDirty = true;
  }

  // ---- session recording --------------------------------------------------------------------

  /** Starts recording raw landmark frames (camera mode only). */
  startRecording(): boolean {
    if (this.status.mode !== 'camera' || this.recorded) return false;
    this.recorded = [];
    this.recordStart = performance.now();
    this.setStatus({ recording: 0 });
    return true;
  }

  /** Stops recording and saves the session as JSON. Returns the number of frames saved. */
  stopRecording(): number {
    const frames = this.recorded;
    if (!frames) return 0;
    this.recorded = null;
    this.setStatus({ recording: null });
    if (frames.length === 0) return 0;
    const name = timestampedName('json', 'hand-session');
    const json = JSON.stringify(encodeSession(frames));
    this.download(new Blob([json], { type: 'application/json' }), name);
    this.showToast(`Saved ${name} (${frames.length} frames)`);
    return frames.length;
  }

  // ---- toasts -------------------------------------------------------------------------------

  showToast(text: string, undo = false): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    const id = ++this.toastSeq;
    this.toastVersion = this.store.getSnapshot().version;
    this.setStatus({ toast: { id, text, undo } });
    this.toastTimer = setTimeout(
      () => {
        if (this.status.toast?.id === id) this.dismissToast();
      },
      undo ? UNDO_TOAST_MS : TOAST_MS,
    );
  }

  dismissToast(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = null;
    this.setStatus({ toast: null });
  }

  /** The toast's Undo button. */
  undoToast(): void {
    if (!this.status.toast?.undo) return;
    this.dismissToast();
    this.store.undo();
  }

  // ---- sources ------------------------------------------------------------------------------

  async startCamera(): Promise<void> {
    this.stop();
    this.setStatus({ mode: 'starting', error: null, replayFinished: false, replayKind: null });
    const src = this.cameraFactory(this.settings.get());
    this.source = src;
    try {
      await src.start(this.handleFrame);
      if (this.source !== src) {
        src.stop(); // stopped or restarted while starting: make sure the camera is released
        return;
      }
      this.lastHandAt = performance.now();
      this.lastLumaAt = 0;
      this.lowLight.reset();
      this.setStatus({
        mode: 'camera',
        delegate: src.delegate ?? null,
        inference: src.inference ?? null,
      });
      this.startPerf();
    } catch (err) {
      src.stop();
      if (this.source !== src) return; // superseded by a stop or restart: nothing to report
      this.source = null;
      const e =
        err instanceof StartError
          ? err
          : new StartError('unknown', err instanceof Error ? err.message : String(err), err);
      console.error('Camera start failed:', e.kind, e.cause ?? e);
      this.setStatus({ mode: 'idle', error: { kind: e.kind, message: e.message } });
    }
  }

  async startReplay(
    source: HandSource,
    { clearFirst = true, kind = 'demo' }: { clearFirst?: boolean; kind?: ReplayKind } = {},
  ): Promise<void> {
    this.stop();
    if (clearFirst) this.store.clear();
    this.source = source;
    this.setStatus({
      mode: 'replay',
      error: null,
      replayFinished: false,
      replayKind: kind,
      delegate: null,
      inference: null,
    });
    this.startPerf();
    await source.start(this.handleFrame);
  }

  /** Called by replay sources when they reach the end. */
  finishReplay(source: HandSource): void {
    if (this.source !== source) return;
    this.stop();
    this.setStatus({ replayFinished: true });
  }

  stop(): void {
    this.stopRecording(); // keep what was recorded rather than losing it
    this.cancelCalibration();
    const src = this.source;
    this.source = null;
    src?.stop();
    this.endGesture();
    this.lastOutput = null;
    this.stopPerf();
    this.setStatus({
      mode: 'idle',
      phase: 'absent',
      hovered: null,
      pressed: null,
      delegate: null,
      inference: null,
      handMissing: false,
      lowLight: false,
    });
  }

  clearError(): void {
    this.setStatus({ error: null });
  }

  // ---- direct pointer input (mouse / pen / touch) -------------------------------------------

  pointerDown(p: Vec2): void {
    this.store.begin(p);
  }

  pointerMove(p: Vec2): void {
    this.store.extend(p);
  }

  pointerUp(p?: Vec2): void {
    this.store.end(p);
  }

  pointerCancel(): void {
    this.store.cancel();
  }

  // ---- export -------------------------------------------------------------------------------

  async savePng(): Promise<void> {
    const blob = await toPngBlob(this.store.getSnapshot().strokes, BOARD);
    const name = timestampedName('png');
    this.download(blob, name);
    this.showToast(`Saved ${name}`);
  }

  saveSvg(): void {
    const svg = toSvg(this.store.getSnapshot().strokes, BOARD);
    const name = timestampedName('svg');
    this.download(new Blob([svg], { type: 'image/svg+xml' }), name);
    this.showToast(`Saved ${name}`);
  }

  // ---- performance --------------------------------------------------------------------------

  private startPerf(): void {
    this.stopPerf();
    this.inference.clear();
    this.latency.clear();
    this.pipelineCost.clear();
    this.recentFrames = [];
    this.longTaskTimes = [];
    if (typeof PerformanceObserver !== 'undefined') {
      try {
        this.longTaskObserver = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) this.longTaskTimes.push(e.startTime);
        });
        this.longTaskObserver.observe({ type: 'longtask', buffered: false });
      } catch {
        this.longTaskObserver = null; // not supported (e.g. Firefox, Safari)
      }
    }
    this.perfTimer = setInterval(() => this.publishPerf(), 500);
  }

  private stopPerf(): void {
    if (this.perfTimer) clearInterval(this.perfTimer);
    this.perfTimer = null;
    this.longTaskObserver?.disconnect();
    this.longTaskObserver = null;
  }

  private publishPerf(): void {
    const now = performance.now();
    this.recentFrames = this.recentFrames.filter((t) => now - t <= 1000);
    this.longTaskTimes = this.longTaskTimes.filter((t) => now - t < 5000);
    this.perf = {
      fps: this.recentFrames.length,
      inferenceP50: this.inference.percentile(50),
      inferenceP95: this.inference.percentile(95),
      latencyP50: this.latency.percentile(50),
      latencyP95: this.latency.percentile(95),
      pipelineP95: this.pipelineCost.percentile(95),
      longTasks: this.longTaskTimes.length,
    };
    for (const l of this.perfListeners) l();
  }

  dispose(): void {
    this.stop();
    this.dismissToast();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
