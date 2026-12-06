import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { WhiteboardEngine } from '../app/engine';
import { SettingsStore } from '../app/settings';
import { PALETTE } from '../board/toolbarLayout';
import { CameraHandSource } from '../vision/cameraSource';
import { ReplayHandSource } from '../vision/replaySource';
import { decodeSession } from '../vision/session';
import { START_ERROR_HELP } from '../vision/source';
import { BoardView } from './BoardView';
import { CameraIcon, PlayIcon, SettingsIcon, StopIcon } from './icons';
import { Notices } from './Notices';
import { PerfHud } from './PerfHud';
import { SettingsPanel } from './SettingsPanel';
import { StatusPill } from './StatusPill';

declare global {
  interface Window {
    /** Read-only debug/test handle (used by the Playwright suite). */
    __whiteboard?: {
      strokeCount: () => number;
      status: () => ReturnType<WhiteboardEngine['getStatus']>;
      engine: WhiteboardEngine;
    };
  }
}

const params = new URLSearchParams(window.location.search);

export function App() {
  const [engine] = useState(
    () =>
      new WhiteboardEngine(
        (s) => new CameraHandSource({ preferWorker: s.worker || params.has('worker') }),
        { settings: new SettingsStore() },
      ),
  );
  const status = useSyncExternalStore(engine.subscribeStatus, engine.getStatus);
  const settings = useSyncExternalStore(engine.settings.subscribe, engine.settings.get);
  const [showSettings, setShowSettings] = useState(params.has('record') || params.has('settings'));
  const snapshot = useSyncExternalStore(engine.store.subscribe, engine.store.getSnapshot);
  const perf = useSyncExternalStore(engine.subscribePerf, engine.getPerf);
  const [showHud, setShowHud] = useState(params.has('hud'));
  const [dismissedIntro, setDismissedIntro] = useState(false);

  const playDemo = useCallback(async () => {
    const { buildDemoScenario } = await import('../fixtures/demo');
    const { frames } = buildDemoScenario();
    const src: ReplayHandSource = new ReplayHandSource(frames, {
      onEnd: () => engine.finishReplay(src),
    });
    await engine.startReplay(src);
  }, [engine]);

  const startCamera = useCallback(() => void engine.startCamera(), [engine]);

  const replayFile = useCallback(
    async (file: File) => {
      let frames;
      try {
        frames = decodeSession(JSON.parse(await file.text()));
      } catch {
        engine.showToast(`${file.name} isn't a hand-session recording.`);
        return;
      }
      const src: ReplayHandSource = new ReplayHandSource(frames, {
        onEnd: () => engine.finishReplay(src),
      });
      await engine.startReplay(src, { kind: 'session' });
    },
    [engine],
  );

  useEffect(() => {
    window.__whiteboard = {
      strokeCount: () => engine.store.getSnapshot().strokes.length,
      status: () => engine.getStatus(),
      engine,
    };
    if (params.has('demo')) void playDemo();
    return () => {
      engine.dispose();
      delete window.__whiteboard;
    };
  }, [engine, playDemo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) engine.store.redo();
        else engine.store.undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        engine.store.redo();
      } else if (mod && key === 's') {
        e.preventDefault();
        if (e.shiftKey) engine.saveSvg();
        else void engine.savePng();
      } else if (mod || e.altKey) {
        return;
      } else if (key === 'p') engine.store.setTool('pen');
      else if (key === 'e') engine.store.setTool('eraser');
      else if (key === 'h') setShowHud((v) => !v);
      else if (key === 'escape') setShowSettings(false);
      else if (key === '[') engine.store.setSizeIndex(snapshot.sizeIndex - 1);
      else if (key === ']') engine.store.setSizeIndex(snapshot.sizeIndex + 1);
      else if (/^[1-9]$/.test(key)) {
        const c = PALETTE[Number(key) - 1];
        if (c) engine.store.setColor(c.value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine, snapshot.sizeIndex]);

  const live = status.mode === 'camera' || status.mode === 'starting';
  const showIntro =
    !dismissedIntro &&
    status.mode === 'idle' &&
    snapshot.strokes.length === 0 &&
    !status.error &&
    !showSettings;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="./favicon.svg" alt="" width={28} height={28} />
          <h1>Hand Gesture Whiteboard</h1>
        </div>
        <div className="topbar-actions">
          <StatusPill status={status} tool={snapshot.tool} />
          {live ? (
            <button type="button" className="btn" onClick={() => engine.stop()}>
              <StopIcon /> Stop camera
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={startCamera}>
              <CameraIcon /> Start camera
            </button>
          )}
          <button type="button" className="btn" onClick={() => void playDemo()}>
            <PlayIcon /> {status.mode === 'replay' ? 'Restart demo' : 'Watch demo'}
          </button>
          <button
            type="button"
            className={`btn btn-icon${showSettings ? ' is-active' : ''}`}
            aria-label="Settings"
            title="Settings"
            aria-expanded={showSettings}
            aria-controls="settings-panel"
            onClick={() => setShowSettings((v) => !v)}
          >
            <SettingsIcon />
          </button>
        </div>
      </header>

      <main className="stage">
        <BoardView
          engine={engine}
          snapshot={snapshot}
          hovered={status.hovered}
          pressed={status.pressed}
          showPreview={status.mode === 'camera' || status.mode === 'replay'}
        >
          {showIntro && (
            <section className="overlay-card intro" aria-labelledby="intro-title">
              <h2 id="intro-title">Draw in the air</h2>
              <p>
                Pinch your <strong>thumb and index finger</strong> to draw. Pinch a toolbar button
                to press it. Everything works hands-free, and the mouse works too.
              </p>
              <div className="intro-actions">
                <button type="button" className="btn btn-primary" onClick={startCamera}>
                  <CameraIcon /> Start camera
                </button>
                <button type="button" className="btn" onClick={() => void playDemo()}>
                  <PlayIcon /> Watch demo (no webcam)
                </button>
              </div>
              <p className="fineprint">
                Hand tracking runs entirely in your browser. Video never leaves your device.
              </p>
              <button type="button" className="link-button" onClick={() => setDismissedIntro(true)}>
                Just draw with the mouse
              </button>
            </section>
          )}

          {status.error && (
            <section className="overlay-card error" role="alert" data-testid="start-error">
              <h2>Couldn&apos;t start the camera</h2>
              <p>{START_ERROR_HELP[status.error.kind]}</p>
              <div className="intro-actions">
                <button type="button" className="btn btn-primary" onClick={startCamera}>
                  Try again
                </button>
                <button type="button" className="btn" onClick={() => void playDemo()}>
                  Watch demo instead
                </button>
                <button type="button" className="btn" onClick={() => engine.clearError()}>
                  Dismiss
                </button>
              </div>
            </section>
          )}

          {(status.mode === 'replay' || status.replayFinished) && (
            <div className="demo-badge" data-testid="demo-badge">
              {status.replayKind === 'session' ? (
                <>
                  <strong>Recorded session.</strong> Real hand landmarks, replayed through the
                  gesture pipeline.
                </>
              ) : (
                <>
                  <strong>Synthetic demo.</strong> A simulated hand, driven through the real gesture
                  pipeline.
                </>
              )}
              {status.replayFinished && (
                <>
                  {' '}
                  <button type="button" className="link-button" onClick={() => void playDemo()}>
                    Replay
                  </button>
                  {' · '}
                  <button type="button" className="link-button" onClick={startCamera}>
                    Try it with your camera
                  </button>
                </>
              )}
            </div>
          )}

          <Notices
            status={status}
            onUndo={() => engine.undoToast()}
            onDismiss={() => engine.dismissToast()}
            onCancelCalibration={() => engine.cancelCalibration()}
            onStopRecording={() => engine.stopRecording()}
          />

          {showSettings && (
            <SettingsPanel
              settings={settings}
              status={status}
              onChange={(patch) => engine.settings.update(patch)}
              onReset={() => engine.settings.reset()}
              onCalibrate={() => {
                if (engine.startCalibration()) setShowSettings(false);
              }}
              onRecord={() => engine.startRecording()}
              onStopRecording={() => engine.stopRecording()}
              onReplayFile={(f) => void replayFile(f)}
              onClose={() => setShowSettings(false)}
            />
          )}

          {showHud && (
            <PerfHud perf={perf} delegate={status.delegate} inference={status.inference} />
          )}
        </BoardView>
      </main>

      <footer className="hints">
        <span>
          <kbd>Pinch</kbd> draw
        </span>
        <span>
          <kbd>Pinch</kbd> a button to press it
        </span>
        <span>
          <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo
        </span>
        <span>
          <kbd>P</kbd>/<kbd>E</kbd> pen/eraser
        </span>
        <span>
          <kbd>Ctrl</kbd>+<kbd>S</kbd> PNG · <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> SVG
        </span>
        <span>
          <kbd>H</kbd> perf HUD
        </span>
      </footer>
    </div>
  );
}
