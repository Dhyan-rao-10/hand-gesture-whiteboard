import type { HandLandmarker } from '@mediapipe/tasks-vision';
import type { HandFrame } from '../input/types';
import { openCamera, stopStream } from './camera';
import { createHandLandmarker, toObservations, type Delegate } from './landmarker';
import { StartError, type HandSource } from './source';

type FrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    cb: (now: number, meta: { captureTime?: number; presentationTime?: number }) => void,
  ) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

/**
 * Live camera → MediaPipe HandLandmarker on the main thread.
 *
 * Frames are pulled with requestVideoFrameCallback where available: it fires once per new
 * camera frame and reports when the frame was captured, which is the start point of the
 * frame-to-ink latency measurement. Otherwise it falls back to requestAnimationFrame plus a
 * currentTime check.
 */
export class CameraHandSource implements HandSource {
  readonly kind = 'camera' as const;
  readonly video: FrameCallbackVideo;
  delegate: Delegate | null = null;
  private stream: MediaStream | null = null;
  private landmarker: HandLandmarker | null = null;
  private running = false;
  private handle = 0;
  private lastTs = -1;
  private lastVideoTime = -1;

  constructor() {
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
      createHandLandmarker({ baseUrl: document.baseURI }),
    ]);
    if (streamResult.status === 'rejected') {
      if (modelResult.status === 'fulfilled') modelResult.value.landmarker.close();
      throw streamResult.reason;
    }
    this.stream = streamResult.value;
    if (modelResult.status === 'rejected') {
      stopStream(this.stream);
      throw modelResult.reason;
    }
    this.landmarker = modelResult.value.landmarker;
    this.delegate = modelResult.value.delegate;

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
    const lm = this.landmarker;
    const v = this.video;
    if (!lm || !this.running || v.readyState < 2 || !v.videoWidth) return;
    // MediaPipe requires strictly increasing timestamps.
    const ts = Math.max(frameTime, this.lastTs + 1);
    this.lastTs = ts;
    const t0 = performance.now();
    const res = lm.detectForVideo(v, ts);
    const inferenceMs = performance.now() - t0;
    onFrame({
      t: ts,
      width: v.videoWidth,
      height: v.videoHeight,
      hands: toObservations(res),
      timing: { frameTime, inferenceMs },
    });
  }

  stop(): void {
    this.running = false;
    if (this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.handle);
    cancelAnimationFrame(this.handle);
    stopStream(this.stream);
    this.stream = null;
    this.video.srcObject = null;
    this.landmarker?.close();
    this.landmarker = null;
  }
}
