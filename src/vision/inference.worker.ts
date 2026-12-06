/**
 * Runs MediaPipe HandLandmarker off the main thread. Frames arrive as transferred ImageBitmaps
 * (zero-copy) and results go back as plain landmark data. MediaPipe's ES-module wasm loader is
 * used here (it only works in module workers); the GPU delegate renders to an OffscreenCanvas
 * that MediaPipe creates itself.
 */
import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { createHandLandmarker, toObservations } from './landmarker';
import type { FromWorker, ToWorker } from './workerProtocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;
let landmarker: HandLandmarker | null = null;

function post(msg: FromWorker): void {
  scope.postMessage(msg);
}

function describe(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  return err.cause ? `${err.message}: ${String(err.cause)}` : err.message;
}

async function handle(msg: ToWorker): Promise<void> {
  switch (msg.type) {
    case 'init':
      try {
        const r = await createHandLandmarker({ baseUrl: msg.baseUrl, moduleWorker: true });
        landmarker = r.landmarker;
        post({ type: 'ready', delegate: r.delegate });
      } catch (err) {
        post({ type: 'init-error', message: describe(err) });
      }
      break;
    case 'frame': {
      const { bitmap, ts } = msg;
      try {
        if (!landmarker) throw new Error('Landmarker not initialised');
        const t0 = performance.now();
        const res = landmarker.detectForVideo(bitmap, ts);
        post({ type: 'result', hands: toObservations(res), inferenceMs: performance.now() - t0 });
      } catch (err) {
        post({ type: 'frame-error', message: describe(err) });
      } finally {
        bitmap.close();
      }
      break;
    }
    case 'close':
      landmarker?.close();
      landmarker = null;
      scope.close();
      break;
  }
}

scope.onmessage = (e: MessageEvent<ToWorker>) => void handle(e.data);
