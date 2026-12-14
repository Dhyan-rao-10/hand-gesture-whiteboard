import { StartError } from './source';

/**
 * Opens the user-facing camera. One stream, one place: the original app opened two competing
 * streams (react-webcam and camera_utils both called getUserMedia on the same <video>).
 *
 * 640×480 is enough for the landmark model (it resizes internally) and keeps capture cheap.
 */
export async function openCamera(): Promise<MediaStream> {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    throw new StartError('insecure-context', 'Camera requires a secure context');
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new StartError('unsupported', 'getUserMedia is not available');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 30 },
      },
    });
  } catch (err) {
    throw classifyCameraError(err);
  }
}

function errorField(err: unknown, key: 'name' | 'message'): string {
  if (typeof err !== 'object' || err === null) return '';
  const v = (err as Record<string, unknown>)[key];
  return typeof v === 'string' ? v : '';
}

/**
 * Maps a getUserMedia rejection to a typed error. Reads `name` from any error-like object:
 * getUserMedia rejects with a DOMException, which is not an `Error` subclass everywhere.
 */
export function classifyCameraError(err: unknown): StartError {
  const name = errorField(err, 'name');
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new StartError('camera-denied', 'Camera permission denied', err);
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new StartError('camera-missing', 'No camera found', err);
    case 'NotReadableError':
    case 'AbortError':
      return new StartError('camera-busy', 'Camera is busy', err);
    default:
      return new StartError('unknown', errorField(err, 'message') || String(err), err);
  }
}

export function stopStream(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((t) => t.stop());
}
