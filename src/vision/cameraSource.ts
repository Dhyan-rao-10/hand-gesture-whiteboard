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
    // Ask for the camera and load the model in parallel: the permission prompt shows up
    // while the 7.8 MB model downloads.
    const [streamResult, modelResult] = await Promise.allSettled([
      openCamera(),
      createInferenceBackend({
        baseUrl: document.baseURI,
        preferWorker: this.options.preferWorker ?? false,
      }),
    ]);
    if (streamResult.status === 'rejected') {
      if (modelResult.status === 'fulfilled') modelResult.value.close();
      throw streamResult.reason;
    }
    this.stream = streamResult.value;
    if (modelResult.status === 'rejected') {
      stopStream(this.stream);
      throw modelResult.reason;
    }
    this.backend = modelResult.value;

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
