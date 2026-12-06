import type { HandObservation } from '../input/types';
import type { Delegate } from './landmarker';

/** Messages between the main thread and the inference worker (`inference.worker.ts`). */
export type ToWorker =
  | { type: 'init'; baseUrl: string }
  | { type: 'frame'; bitmap: ImageBitmap; ts: number }
  | { type: 'close' };

export type FromWorker =
  | { type: 'ready'; delegate: Delegate }
  | { type: 'init-error'; message: string }
  | { type: 'result'; hands: HandObservation[]; inferenceMs: number }
  | { type: 'frame-error'; message: string };
