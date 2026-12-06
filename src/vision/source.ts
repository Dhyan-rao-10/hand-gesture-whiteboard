import type { HandFrame } from '../input/types';

/**
 * Anything that produces hand frames: the live camera + model, or a replayed recording.
 * The rest of the app can't tell them apart, which is what makes the no-webcam demo and the
 * fixture tests exercise the same code paths as real use.
 */
export interface HandSource {
  readonly kind: 'camera' | 'replay';
  start(onFrame: (frame: HandFrame) => void): Promise<void>;
  stop(): void;
}

export type StartErrorKind =
  | 'insecure-context'
  | 'unsupported'
  | 'camera-denied'
  | 'camera-missing'
  | 'camera-busy'
  | 'model-failed'
  | 'unknown';

export class StartError extends Error {
  constructor(
    readonly kind: StartErrorKind,
    message: string,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = 'StartError';
  }
}

export const START_ERROR_HELP: Record<StartErrorKind, string> = {
  'insecure-context': 'The camera only works on https:// or localhost.',
  unsupported: "This browser can't access a camera. Try a recent Chrome, Edge or Firefox.",
  'camera-denied':
    'Camera permission was denied. Allow it in the address bar, then try again. Video never leaves your device.',
  'camera-missing': 'No camera was found. Connect one, or watch the demo instead.',
  'camera-busy': 'The camera is in use by another app. Close it and try again.',
  'model-failed':
    'The hand-tracking model failed to load. Check your connection and try again. WebGL or WebAssembly may also be blocked.',
  unknown: 'Something went wrong starting the camera.',
};
