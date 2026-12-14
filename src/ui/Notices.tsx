import type { EngineStatus } from '../app/engine';

interface Props {
  status: EngineStatus;
  onUndo: () => void;
  onDismiss: () => void;
  onCancelCalibration: () => void;
  onStopRecording: () => void;
}

/**
 * Messages at the top of the board: camera hints (no hand, too dark) and toasts (cleared,
 * saved). They sit away from the toolbar so they never cover an air-click target.
 */
export function Notices({
  status,
  onUndo,
  onDismiss,
  onCancelCalibration,
  onStopRecording,
}: Props) {
  const camera = status.mode === 'camera';
  const calibrating = status.calibration !== null;
  const hint =
    !camera || calibrating
      ? null
      : status.lowLight
        ? 'It looks too dark for reliable hand tracking. Turn on a light or face a window.'
        : status.handMissing
          ? "No hand in view. Hold one hand up, palm towards the camera, about an arm's length away."
          : null;
  const toast = status.toast;
  return (
    <div className="notices">
      {calibrating && (
        <div className="notice notice-calibration" role="status" data-testid="calibration">
          <span>
            <strong>Calibrating reach.</strong> Move your hand slowly around the edges of where you
            can comfortably reach. Nothing is drawn meanwhile.
          </span>
          <progress max={1} value={status.calibration ?? 0} aria-label="Calibration progress" />
          <button type="button" className="link-button" onClick={onCancelCalibration}>
            Cancel
          </button>
        </div>
      )}
      {status.recording !== null && (
        <div className="notice notice-recording" data-testid="recording">
          <span className="rec-dot" aria-hidden="true" />
          <span>Recording hand landmarks · {status.recording} s</span>
          <button type="button" className="link-button" onClick={onStopRecording}>
            Stop and save
          </button>
        </div>
      )}
      {hint && (
        <div className="notice notice-hint" role="status" data-testid="camera-hint">
          {hint}
        </div>
      )}
      <div aria-live="polite">
        {toast && (
          <div className="notice notice-toast" key={toast.id} data-testid="toast">
            <span>{toast.text}</span>
            {toast.undo && (
              <>
                <span className="notice-sub">Pinch Undo on the toolbar, or</span>
                <button type="button" className="link-button" onClick={onUndo}>
                  Undo
                </button>
              </>
            )}
            <button
              type="button"
              className="notice-close"
              aria-label="Dismiss message"
              onClick={onDismiss}
            >
              ×
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
