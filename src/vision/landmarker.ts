import type { HandLandmarker, HandLandmarkerResult } from '@mediapipe/tasks-vision';
import type { HandObservation } from '../input/types';
import { StartError } from './source';

/**
 * Versioned model URL (float16, version 1), so the model can't change under us. Override with
 * VITE_HAND_MODEL_URL to self-host it.
 */
export const MODEL_URL: string =
  import.meta.env.VITE_HAND_MODEL_URL ??
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/** Where the Vite plugin serves the self-hosted wasm runtime (see vite.config.ts). */
export function wasmBaseUrl(base: string): string {
  return new URL('mediapipe/wasm', base).href;
}

export type Delegate = 'GPU' | 'CPU';

export interface LandmarkerOptions {
  /** Base URL to resolve the wasm path against (document.baseURI or the worker's location). */
  baseUrl: string;
  /**
   * True inside a module worker. MediaPipe's ES-module wasm loader only works there; the main
   * thread needs the classic loader, which MediaPipe injects as a <script>.
   */
  moduleWorker?: boolean;
  canvas?: OffscreenCanvas | HTMLCanvasElement;
  preferDelegate?: Delegate;
}

/**
 * Creates a HandLandmarker in VIDEO mode, trying the GPU delegate first and falling back to
 * CPU (old GPUs, blocklisted drivers and headless browsers often have no usable WebGL2).
 */
export async function createHandLandmarker(
  opts: LandmarkerOptions,
): Promise<{ landmarker: HandLandmarker; delegate: Delegate }> {
  let vision;
  let HandLandmarkerCtor: typeof HandLandmarker;
  try {
    const mod = await import('@mediapipe/tasks-vision');
    HandLandmarkerCtor = mod.HandLandmarker;
    vision = await mod.FilesetResolver.forVisionTasks(
      wasmBaseUrl(opts.baseUrl),
      opts.moduleWorker ?? false,
    );
  } catch (err) {
    throw new StartError('model-failed', 'Could not load the MediaPipe runtime', err);
  }
  const order: Delegate[] = opts.preferDelegate === 'CPU' ? ['CPU'] : ['GPU', 'CPU'];
  let lastErr: unknown;
  for (const delegate of order) {
    try {
      const landmarker = await HandLandmarkerCtor.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        ...(opts.canvas ? { canvas: opts.canvas } : {}),
      });
      return { landmarker, delegate };
    } catch (err) {
      lastErr = err;
    }
  }
  throw new StartError('model-failed', 'Could not create the hand landmarker', lastErr);
}

/** Converts MediaPipe's result into the pipeline's plain data shape. */
export function toObservations(res: HandLandmarkerResult): HandObservation[] {
  const hands: HandObservation[] = [];
  res.landmarks.forEach((lm, i) => {
    const cat = res.handedness[i]?.[0];
    const world = res.worldLandmarks[i];
    hands.push({
      landmarks: lm.map((p) => ({ x: p.x, y: p.y, z: p.z })),
      world: world?.map((p) => ({ x: p.x, y: p.y, z: p.z })),
      handedness: cat?.categoryName === 'Left' ? 'Left' : 'Right',
      score: cat?.score ?? 1,
    });
  });
  return hands;
}
