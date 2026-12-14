import type { HandFrame } from '../input/types';
import { openCamera, stopStream } from './camera';
import {
  createInferenceBackend,
  type DetectResult,
  type InferenceBackend,
  type InferenceMode,
} from './inference';
import type { Delegate } from './landmarker';
import { StartError, type HandSource } from './source';

type FrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    cb: (now: number, meta: { captureTime?: number; presentationTime?: number }) => void,
  ) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

export interface CameraSourceOptions {
  /** Run inference in a Web Worker (falls back to the main thread if that fails). */
  preferWorker?: boolean;
}

/**
 * Live camera → MediaPipe HandLandmarker (main thread, or a worker when asked for).
 *
 * Frames are pulled with requestVideoFrameCallback where available: it fires once per new
 * camera frame and reports when the frame was captured, which is the start point of the
 * frame-to-ink latency measurement. Otherwise it falls back to requestAnimationFrame plus a
 * currentTime check.
 */
export class CameraHandSource implements HandSource {
  readonly kind = 'camera' as const;
  readonly video: FrameCallbackVideo;
  private stream: MediaStream | null = null;
  private backend: InferenceBackend | null = null;
  private running = false;
  /** Set by stop(); a start() still in progress notices it and cleans up. */
  private stopped = false;
  private handle = 0;
  private lastTs = -1;
  private lastVideoTime = -1;

  constructor(private readonly options: CameraSourceOptions = {}) {
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.autoplay = true;
  }

  async start(onFrame: (frame: HandFrame) => void): Promise<void> {
    this.stopped = false;
    // Ask for the camera and load the model in parallel: the permission prompt shows up
    // while the 7.8 MB model downloads. But a camera error is reported at once, without
    // waiting for the download.
    const model = createInferenceBackend({
      baseUrl: document.baseURI,
      preferWorker: this.options.preferWorker ?? false,
    });
    model.catch(() => {}); // handled below; avoids an "unhandled rejection" in the meantime
    let stream: MediaStream;
    try {
      stream = await openCamera();
    } catch (err) {
      model.then(
        (b) => b.close(),
        () => {},
      );
      throw err;
    }
    let backend: InferenceBackend;
    try {
      backend = await model;
    } catch (err) {
      stopStream(stream);
      throw err;
    }
    if (this.stopped) {
      // Stopped while starting: release everything instead of leaving the camera on.
      stopStream(stream);
      backend.close();
      return;
    }
    this.stream = stream;
    this.backend = backend;

    this.video.srcObject = this.stream;
    try {
      await this.video.play();
    } catch (err) {
      this.stop();
      throw new StartError('camera-busy', 'Could not play the camera stream', err);
    }
    this.running = true;
    this.schedule(onFrame);
  }

  get delegate(): Delegate | null {
    return this.backend?.delegate ?? null;
  }

  get inference(): InferenceMode | null {
    return this.backend?.mode ?? null;
  }

  private schedule(onFrame: (frame: HandFrame) => void): void {
    if (!this.running) return;
    const v = this.video;
    if (v.requestVideoFrameCallback) {
      this.handle = v.requestVideoFrameCallback((now, meta) => {
        this.process(meta.captureTime ?? meta.presentationTime ?? now, onFrame);
        this.schedule(onFrame);
      });
    } else {
      this.handle = requestAnimationFrame((now) => {
        if (v.currentTime !== this.lastVideoTime) {
          this.lastVideoTime = v.currentTime;
          this.process(now, onFrame);
        }
        this.schedule(onFrame);
      });
    }
  }

  private process(frameTime: number, onFrame: (frame: HandFrame) => void): void {
    const backend = this.backend;
    const v = this.video;
    if (!backend || !this.running || v.readyState < 2 || !v.videoWidth) return;
    // MediaPipe requires strictly increasing timestamps.
    const ts = Math.max(frameTime, this.lastTs + 1);
    const { videoWidth: width, videoHeight: height } = v;
    const result = backend.detect(v, ts);
    if (result === null) return; // still busy with the previous frame: drop this one
    this.lastTs = ts;
    const emit = (r: DetectResult) => {
      if (!this.running || this.backend !== backend) return;
      onFrame({
        t: ts,
        width,
        height,
        hands: r.hands,
        timing: { frameTime, inferenceMs: r.inferenceMs },
      });
    };
    if (result instanceof Promise) {
      result.then(emit, (err: unknown) => console.warn('Hand detection failed for a frame', err));
    } else {
      emit(result);
    }
  }

  stop(): void {
    this.stopped = true;
    this.running = false;
    if (this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.handle);
    cancelAnimationFrame(this.handle);
    stopStream(this.stream);
    this.stream = null;
    this.video.srcObject = null;
    this.backend?.close();
    this.backend = null;
  }
}
