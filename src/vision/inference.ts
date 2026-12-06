import type { HandLandmarker } from '@mediapipe/tasks-vision';
import type { HandObservation } from '../input/types';
import { createHandLandmarker, toObservations, type Delegate } from './landmarker';
import { StartError } from './source';
import type { FromWorker, ToWorker } from './workerProtocol';

export type InferenceMode = 'main' | 'worker';

export interface DetectResult {
  hands: HandObservation[];
  inferenceMs: number;
}

/** Where hand inference runs. The camera source can't tell the two apart. */
export interface InferenceBackend {
  readonly mode: InferenceMode;
  readonly delegate: Delegate;
  /**
   * Detects hands in the current video frame. Returns null when the frame is dropped because
   * the previous one is still being processed (keeps latency bounded instead of queueing).
   */
  detect(video: HTMLVideoElement, ts: number): DetectResult | Promise<DetectResult> | null;
  close(): void;
}

export class MainThreadBackend implements InferenceBackend {
  readonly mode = 'main' as const;

  private constructor(
    private readonly landmarker: HandLandmarker,
    readonly delegate: Delegate,
  ) {}

  static async create(baseUrl: string): Promise<MainThreadBackend> {
    const { landmarker, delegate } = await createHandLandmarker({ baseUrl });
    return new MainThreadBackend(landmarker, delegate);
  }

  detect(video: HTMLVideoElement, ts: number): DetectResult {
    const t0 = performance.now();
    const res = this.landmarker.detectForVideo(video, ts);
    return { hands: toObservations(res), inferenceMs: performance.now() - t0 };
  }

  close(): void {
    this.landmarker.close();
  }
}

/** The subset of Worker the backend uses (so tests can supply a fake). */
export interface WorkerLike {
  postMessage(msg: ToWorker, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  terminate(): void;
}

export interface WorkerBackendDeps {
  makeWorker: () => WorkerLike;
  toBitmap: (video: HTMLVideoElement) => Promise<ImageBitmap>;
  /** How long model loading in the worker may take before giving up. */
  initTimeoutMs: number;
}

const defaultWorkerDeps: WorkerBackendDeps = {
  makeWorker: () =>
    new Worker(new URL('./inference.worker.ts', import.meta.url), {
      type: 'module',
    }) as unknown as WorkerLike,
  toBitmap: (video) => createImageBitmap(video),
  initTimeoutMs: 30_000,
};

export class WorkerBackend implements InferenceBackend {
  readonly mode = 'worker' as const;
  private pending: {
    resolve: (r: DetectResult) => void;
    reject: (e: Error) => void;
  } | null = null;
  private busy = false;

  private constructor(
    private readonly worker: WorkerLike,
    readonly delegate: Delegate,
    private readonly toBitmap: WorkerBackendDeps['toBitmap'],
  ) {
    worker.onmessage = (e) => this.onMessage(e.data);
    worker.onerror = (e) => this.settle(new Error(e.message || 'Worker error'));
  }

  static create(baseUrl: string, deps: Partial<WorkerBackendDeps> = {}): Promise<WorkerBackend> {
    const d = { ...defaultWorkerDeps, ...deps };
    return new Promise((resolve, reject) => {
      let worker: WorkerLike;
      try {
        worker = d.makeWorker();
      } catch (err) {
        reject(new StartError('model-failed', 'Could not start the inference worker', err));
        return;
      }
      const fail = (message: string) => {
        clearTimeout(timer);
        worker.terminate();
        reject(new StartError('model-failed', `Inference worker failed: ${message}`));
      };
      const timer = setTimeout(() => fail('timed out loading the model'), d.initTimeoutMs);
      worker.onerror = (e) => fail(e.message || 'script error');
      worker.onmessage = (e) => {
        if (e.data.type === 'ready') {
          clearTimeout(timer);
          resolve(new WorkerBackend(worker, e.data.delegate, d.toBitmap));
        } else if (e.data.type === 'init-error') {
          fail(e.data.message);
        }
      };
      worker.postMessage({ type: 'init', baseUrl });
    });
  }

  private onMessage(msg: FromWorker): void {
    if (msg.type === 'result')
      this.settle(null, { hands: msg.hands, inferenceMs: msg.inferenceMs });
    else if (msg.type === 'frame-error') this.settle(new Error(msg.message));
  }

  private settle(err: Error | null, result?: DetectResult): void {
    const p = this.pending;
    this.pending = null;
    this.busy = false;
    if (!p) return;
    if (err) p.reject(err);
    else p.resolve(result!);
  }

  detect(video: HTMLVideoElement, ts: number): Promise<DetectResult> | null {
    if (this.busy) return null;
    this.busy = true;
    return this.toBitmap(video).then(
      (bitmap) =>
        new Promise<DetectResult>((resolve, reject) => {
          this.pending = { resolve, reject };
          this.worker.postMessage({ type: 'frame', bitmap, ts }, [bitmap]);
        }),
      (err: unknown) => {
        this.busy = false;
        throw err;
      },
    );
  }

  close(): void {
    this.settle(new Error('closed'));
    this.worker.postMessage({ type: 'close' });
    // Give the worker a moment to release the GPU context, then make sure it's gone.
    setTimeout(() => this.worker.terminate(), 500);
  }
}

export function workerSupported(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap !== 'undefined'
  );
}

export interface BackendOptions {
  baseUrl: string;
  preferWorker: boolean;
  /** Overrides for tests. */
  createWorker?: (baseUrl: string) => Promise<InferenceBackend>;
  createMain?: (baseUrl: string) => Promise<InferenceBackend>;
  workerSupported?: () => boolean;
}

/**
 * Picks the inference backend: the worker when asked for and supported, otherwise (or if the
 * worker fails to start) the main thread. A worker failure is logged, not shown: the app
 * still works, just with inference on the main thread.
 */
export async function createInferenceBackend(opts: BackendOptions): Promise<InferenceBackend> {
  const supported = (opts.workerSupported ?? workerSupported)();
  const createWorker = opts.createWorker ?? ((b) => WorkerBackend.create(b));
  const createMain = opts.createMain ?? ((b) => MainThreadBackend.create(b));
  if (opts.preferWorker && supported) {
    try {
      return await createWorker(opts.baseUrl);
    } catch (err) {
      console.warn('Worker inference unavailable; using the main thread.', err);
    }
  }
  return createMain(opts.baseUrl);
}
