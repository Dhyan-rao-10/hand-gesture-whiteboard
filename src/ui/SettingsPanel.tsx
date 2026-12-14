import { useId, useRef } from 'react';
import type { EngineStatus } from '../app/engine';
import type { Settings } from '../app/settings';

interface Props {
  settings: Settings;
  status: EngineStatus;
  onChange: (patch: Partial<Settings>) => void;
  onReset: () => void;
  onCalibrate: () => void;
  onRecord: () => void;
  onStopRecording: () => void;
  onReplayFile: (file: File) => void;
  onClose: () => void;
}

const SENSITIVITY = ['Firm pinch', 'Firmer', 'Default', 'Lighter', 'Light pinch'];
const SMOOTHING = ['Most responsive', 'Responsive', 'Default', 'Steadier', 'Steadiest'];

function Level({
  label,
  hint,
  value,
  names,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  names: string[];
  onChange: (v: number) => void;
}) {
  const id = useId();
  return (
    <div className="setting">
      <label htmlFor={id}>
        {label} <span className="setting-value">{names[value - 1]}</span>
      </label>
      <input
        id={id}
        type="range"
        min={1}
        max={5}
        step={1}
        value={value}
        aria-valuetext={names[value - 1]}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <p className="setting-hint">{hint}</p>
    </div>
  );
}

/**
 * Settings and tools for tuning on real hardware. Everything here maps onto one pipeline
 * parameter (see src/app/settings.ts) and is saved in this browser.
 */
export function SettingsPanel(p: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const camera = p.status.mode === 'camera';
  const recording = p.status.recording !== null;
  return (
    <aside className="settings-panel" id="settings-panel" aria-label="Settings">
      <header>
        <h2>Settings</h2>
        <button
          type="button"
          className="notice-close"
          aria-label="Close settings"
          onClick={p.onClose}
        >
          ×
        </button>
      </header>

      <Level
        label="Pinch sensitivity"
        hint="Lighter if pinches are missed; firmer if it draws when you don't mean to."
        value={p.settings.sensitivity}
        names={SENSITIVITY}
        onChange={(sensitivity) => p.onChange({ sensitivity })}
      />
      <Level
        label="Smoothing"
        hint="Steadier lines lag a little more behind your hand."
        value={p.settings.smoothing}
        names={SMOOTHING}
        onChange={(smoothing) => p.onChange({ smoothing })}
      />

      <div className="setting">
        <span className="setting-label">
          Reach <span className="setting-value">{p.settings.roi ? 'Calibrated' : 'Default'}</span>
        </span>
        <div className="setting-row">
          <button
            type="button"
            className="btn"
            disabled={!camera || p.status.calibration !== null}
            onClick={p.onCalibrate}
          >
            Calibrate reach
          </button>
          {p.settings.roi && (
            <button type="button" className="btn" onClick={() => p.onChange({ roi: null })}>
              Use default
            </button>
          )}
        </div>
        <p className="setting-hint">
          {camera
            ? 'For 5 seconds, move your hand around the edges of where you can comfortably reach.'
            : 'Start the camera first.'}
        </p>
      </div>

      <div className="setting">
        <label className="setting-check">
          <input
            type="checkbox"
            checked={p.settings.worker}
            onChange={(e) => p.onChange({ worker: e.target.checked })}
          />
          Track hands in a background thread
        </label>
        <p className="setting-hint">Experimental. Takes effect the next time the camera starts.</p>
      </div>

      <div className="setting">
        <span className="setting-label">Recordings</span>
        <div className="setting-row">
          {recording ? (
            <button type="button" className="btn btn-rec" onClick={p.onStopRecording}>
              Stop and save ({p.status.recording} s)
            </button>
          ) : (
            <button type="button" className="btn" disabled={!camera} onClick={p.onRecord}>
              Record hand session
            </button>
          )}
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            Replay a session…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            data-testid="session-file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) p.onReplayFile(f);
              e.target.value = '';
            }}
          />
        </div>
        <p className="setting-hint">
          Saves hand landmarks only (no video) as JSON. Use recordings to re-tune the gesture
          thresholds: see docs/TESTING.md.
        </p>
      </div>

      <button type="button" className="link-button" onClick={p.onReset}>
        Reset all settings
      </button>
    </aside>
  );
}
