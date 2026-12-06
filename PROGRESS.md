# PROGRESS

> If you are resuming (after context compaction or a pause), re-read PLAN.md and this file first, then continue from **Next step**.

## Status

| Milestone                 | State                    |
| ------------------------- | ------------------------ |
| Plan (Phases 1–3)         | ✅ committed (`PLAN.md`) |
| M0 Scaffold               | ✅ done                  |
| M1 Vertical slice         | ✅ done                  |
| M2 Gesture engine         | ✅ done                  |
| M3 Document model         | ✅ done                  |
| M4 Hands-free UI          | ✅ done                  |
| M5 Performance            | ✅ done                  |
| M6 Calibration & settings | ✅ done                  |
| M7 E2E + deploy           | ✅ done                  |
| M8 Presentation           | ✅ done                  |

## Next step

All milestones are done. Quality pass: re-check every claim in the README against the code and the test output, look for gaps in test coverage, then write the Morning summary at the top of this file and make the final commit.

## Log

### M0 Scaffold

- Removed CRA (`react-scripts`), legacy `@mediapipe/hands`, `camera_utils`, `drawing_utils`, `react-webcam` and all CRA boilerplate files.
- New stack: Vite 8, React 19.3, TypeScript 6.0 (strict, `noUncheckedIndexedAccess`), Vitest 5, ESLint 10 flat config with typescript-eslint and react-hooks, Prettier, Playwright (installed, used in M7).
- `@mediapipe/tasks-vision` pinned to `1.3.0`. The wasm runtime is self-hosted via a small Vite plugin in `vite.config.ts` (serves from node_modules in dev and emits to `dist/mediapipe/wasm/` in build).
- MIT LICENSE, `.gitattributes` (LF), CI workflow (`.github/workflows/ci.yml`: lint, format check, typecheck, test, build).
- `npm run lint`, `format:check`, `typecheck`, `test`, `build`: all pass.

### M1 Vertical slice

- `src/input/`: types, geometry (3D world-landmark pinch ratio normalised by palm size; thumb/index midpoint pointer), 2D One-Euro filter (vector-speed cutoff), ROI mapping (board aspect, mirrored, edges reachable) with inverse and `fitRoi`, the full gesture state machine (hysteresis, press/release debounce, tail trimming, loss grace), and `GesturePipeline`.
- `src/board/`: vector strokes, snapshot undo/redo history, stroke eraser geometry, midpoint-quadratic path smoothing (shared by canvas and SVG), a two-layer canvas renderer (incremental ink + live layer), PNG/SVG export, `BoardStore`, an in-board toolbar laid out in board units, and `AirController` (pinch over a button = air click).
- `src/vision/`: one `getUserMedia` stream with typed errors, HandLandmarker (GPU, then CPU fallback) driven by `requestVideoFrameCallback`, and `ReplayHandSource`.
- `src/fixtures/`: deterministic synthetic hand (21 image + world landmarks; pose, scale, roll, tilt, handedness, noise), `ScenarioBuilder`, and the scripted demo (`?demo`).
- `src/app/engine.ts`: wires everything outside React; rAF render loop; perf stats. UI: top bar, status pill, intro card, error card, demo badge, camera PiP with ROI box, skeleton and pinch meter; perf HUD (H).
- **Verified in a real browser (Edge via the in-app pane, dev server):** the demo draws 13 strokes and makes 3 air-clicked colour changes. The real MediaPipe path loads on the main thread with the GPU delegate: model load 766 ms, median inference 6.4 ms on a blank 640×480 frame on this machine (a fast laptop (Ryzen 7 7840HS, Radeon 780M integrated GPU), so not representative of a mid-range target).
- Tests: 38 passing (One-Euro, geometry invariance, mapping, App component with mouse drawing + undo/redo).

### M2 Gesture engine

- `src/fixtures/harness.ts`: `runFrames` runs frames through the exact app path (pipeline → AirController → BoardStore). Metric helpers: intended strokes from ground truth, endpoint error, and a **naive baseline** (single threshold on the same ratio, no hysteresis or debounce).
- `gestureMachine.test.ts` (15 tests): every transition, hysteresis band, press/release debounce, tail trimming, loss grace, and a property test (50 random 300-frame sequences: downs and ups always balanced, no moves outside a stroke).
- `scenarios.test.ts` (25 tests): 10 s of hover jitter → 0 strokes; 20 s of borderline hover at ratio 0.40 → 0 strokes (naive detector: >5); glitches mid-stroke (1–2 frames misread open, 3–5 frames lost) → still 1 stroke (naive: 2); long loss ends the stroke without a jump; release hook trimmed; invariance (left hand, 0.6×/1.6× scale, ±30° roll, 45° tilt, 16:9 camera, 2.5 px noise); air-click, slide-off cancel, strokes passing over the toolbar, eraser + undo; the demo session (13 strokes, 3 colour changes).
- Fixed a fixture bug found by the tests: `stroke()` ended right after release, so the 80 ms release confirmation never happened before the harness reset the machine. It now settles for 150 ms.

### M3 Document model

- Tests: `store.test.ts` (history limits, commit, point spacing, live stroke doesn't notify React, cancel, immutable snapshots, eraser as one undoable step, live hiding while erasing, radius + width reach, no-op erase, undoable clear, toolbar routing, tool switch mid-stroke, size clamp) and `geometry.test.ts` (segment distances, eraser hit-testing incl. fast swipes and dots, path commands, SVG and canvas tracing agree, SVG export and escaping, toolbar layout has unambiguous hit areas). 105 tests total.
- SVG export (`Ctrl+Shift+S`) alongside PNG (`Ctrl+S` / toolbar). PNG uses the board's background colour (fixes the original black-under-"white" export).
- **Resize bug found in the browser and fixed:** at 768 px the board kept its old pixel width and overflowed, because the grid track's min-content width was pinned by the board. Now `minmax(0, 1fr)` tracks and a shrinkable frame let the board refit. I checked at 768×1024: the board fits, both strokes are preserved, and there is no horizontal overflow.

### M4 Hands-free UI

- Most of M4 landed with M1 (air-clickable toolbar with hover/press states, status pill, camera PiP with ROI box and skeleton, intro card, error card). This milestone added the missing pieces:
- **Undoable Clear with a toast:** "Cleared N strokes · Undo". The offer is withdrawn as soon as the board changes again (otherwise a late click would undo the wrong thing). Undo toasts stay up 10 s, info toasts ("Saved …png") 4 s. The toolbar Undo button is the hands-free path.
- **Camera hints:** "No hand in view…" after 2.5 s without a hand, and "too dark" from a 32×24 luma sample once a second with hysteresis (`src/vision/lighting.ts`). Shown at the top of the board, away from the toolbar's air-click targets.
- **Bug found by the new camera-denied test:** `classifyCameraError` only read `err.name` when `err instanceof Error`. `getUserMedia` rejects with a `DOMException`, which isn't an `Error` subclass in every environment, so a denied permission could show the generic "Something went wrong" message. It now reads `name` from any error-like object. Covered by `camera.test.ts`.
- Tests: engine (toasts, stale undo offer, auto-hide, typed start errors, no-hand hint), lighting, camera error classification, and App tests for the Clear toast and for the camera-denied card through the real `CameraHandSource` with a mocked `getUserMedia`. 129 tests.
- `src/fixtures/format.ts`: the JSON session format for recorded landmark sessions (validated decode, compact encoding); used by the M6 recorder.
- **Browser check:** Clear toast and its Undo, and the denied-camera card with a mocked `getUserMedia`, both verified in the real browser. A live camera loop check (a `canvas.captureStream()` as a fake camera) was **blocked**: the in-app browser pane is hidden while nobody is watching, so `requestAnimationFrame` and `requestVideoFrameCallback` never fire. This moves to M7, using headless Playwright with Chromium's fake camera device.

### M5 Performance

- `npm run bench` (`scripts/bench.ts`, metric functions in `src/fixtures/metrics.ts` with tests): jitter at rest, lag (cross-correlation) and tracking error while moving, a 1€ tuning sweep, false strokes per minute while hovering and strokes per intended stroke under glitches (both against the naive baseline), and per-frame compute cost. Results are in `docs/PERFORMANCE.md`.
- **Bench bug caught before it misled anything:** the first lag table showed identical numbers at every speed, because the circle was built from segments shorter than one frame of travel, so `path()` emitted one frame per segment whatever the speed. Added `ScenarioBuilder.follow()` (time-parametrised paths).
- **Retuned the 1€ filter from the data:** `minCutoff 0.5, beta 0.01` beats the first guess (1.2 / 0.004) on jitter _and_ lag at every speed tested (PLAN A11). All tests still pass.
- **Worker inference** (`src/vision/inference.ts`, `inference.worker.ts`): an `InferenceBackend` interface with main-thread and module-worker implementations; ImageBitmap transfer; frames dropped (not queued) while one is in flight; 30 s init timeout; automatic fallback to the main thread. Opt-in via `?worker` (PLAN A12). Separate `tsconfig.worker.json` (WebWorker lib) in `npm run typecheck`.
- **Verified in the real browser:** dev server: the worker loads the model on the GPU delegate in 581 ms, median inference 7.3 ms on a 640×480 frame. Production build (`vite preview`): `?worker` camera start (canvas-stream fake camera) reaches camera mode with GPU in the worker in 872 ms, using the bundled `inference.worker-*.js`.
- HUD gained an "Inference on" row (GPU/CPU · main/worker).
- Tests: 8 for the worker backend and backend selection (fake worker: round trip, frame dropping, frame errors, init error, init timeout, fallback). 142 total.

### M6 Calibration & settings

- **Settings** (`src/app/settings.ts`, `SettingsPanel.tsx`, gear button or `?settings`): pinch sensitivity (5 levels, each a pinch-enter/exit pair with the same 0.15 hysteresis band), smoothing (5 levels of 1€ `minCutoff`), worker inference toggle, calibrated region. Level 3 reproduces the tested defaults exactly (asserted). Persisted in localStorage, parsed defensively (corrupt or out-of-range values fall back), applied live to the pipeline.
- **Reach calibration** (`src/input/calibration.ts`): 5 s sweep; the outer 3% of samples per axis are trimmed so a misdetection can't stretch the region; then `fitRoi`. Drawing and air clicks are suppressed during the sweep. Progress notice with Cancel; the settings panel closes so the board stays visible.
- **Recorder:** Settings › Record hand session (or `?record`), up to 120 s, saves `hand-session-<date>.json` (landmarks only, no video; format in `src/vision/session.ts`, moved from `src/fixtures/format.ts`). Stopping the camera saves a recording in progress rather than losing it.
- **Replay a session file** from Settings; the badge says "Recorded session" instead of "Synthetic demo".
- **Real-data workflow:** `src/fixtures/recorded/` (README explains), `recorded.test.ts` enforces each file's optional `expect: { strokes }`, and `npm run fixtures` prints strokes, expectations and pinch-ratio percentiles per file, with `--enter/--exit/--sensitivity/--smoothing` overrides for re-tuning. Checked with temporary files (one right, one wrong expectation): the report flags ✗ and the test fails, as intended.
- The settings panel sits on the left so it doesn't cover the camera preview and its pinch meter, which is what you watch while tuning sensitivity.
- Tests: settings (mapping, parsing, persistence), calibration (centre/off-centre sweeps, outlier rejection, too few samples), engine (calibration end to end, recording to a decodable file, save-on-stop, live reconfiguration), App (settings persist, session file replay and rejection). 166 total.

### M7 E2E + deploy

- `playwright.config.ts`: tests run against the **production build** (`vite build` + `vite preview` on port 4174), so they cover the real bundling of the wasm runtime and the worker. Chromium is launched with a **fake camera device**.
- `tests/board.spec.ts` (8): accessible names on every button, mouse drawing with real pixel checks on the ink canvas, undo/redo via toolbar and keyboard, the Clear toast's Undo, the eraser, resize keeping ink (aspect and fit checked), the full synthetic demo (13 strokes, 3 hands-free colour changes, Blue pressed at the end), replaying a session file from Settings, settings surviving a reload. An auto fixture fails any test whose page logs an error.
- `tests/camera.spec.ts` (3): the denied-camera card (shown within 3 s), and **the live camera path end to end** with Chromium's fake camera, main thread and worker. Frames flow through MediaPipe and the pipeline, the no-hand hint appears, and the HUD shows live numbers. **This closes the M4 blocker** (the hidden in-app pane couldn't run animation frames; headless Playwright can).
- **Three real bugs found while writing these tests:**
  1. **The HUD's frame→ink latency was wrong** (5 ms reported with 159 ms main-thread inference). It used the `requestAnimationFrame` timestamp, which is the start of the rendering frame and predates the inference that runs in the same frame's video-frame callback. Now it uses `performance.now()` at paint time, and an e2e invariant checks that latency ≥ inference on the main thread.
  2. **A denied camera waited for the 7.8 MB model download** before showing its error (`Promise.allSettled`). Camera errors now fail fast; a model that finishes loading afterwards is closed.
  3. **Stopping while the camera was still starting left the camera on** (the engine dropped the source without stopping it). Fixed in both the engine and `CameraHandSource`, with unit tests for both orders of events.
- CI: an `e2e` job after `check` (installs Chromium, runs `npm run e2e`, uploads the HTML report); the benchmark is written to the job summary. `deploy.yml` builds, tests and publishes `dist/` to GitHub Pages on pushes to `master`/`main`. Action versions (`checkout@v6`, `setup-node@v6`, `upload-artifact@v7`, `configure-pages@v5`, `upload-pages-artifact@v5`, `deploy-pages@v4`) were picked from a web search on 2026-12-07; the YAML parses, but I can't run GitHub Actions from here (see Decisions).
- Headless numbers (software WebGL, so not representative): ~5 fps, inference p50 ~155 ms, frame→ink p50 ~168 ms (main) / ~178 ms (worker).
- `npm run e2e`: 11 passed (29 s). Unit tests: 168.

### M8 Presentation

- **README** rewritten from scratch: pitch, CI and licence badges, live-demo links (they work once Pages is enabled), a screenshot of the synthetic demo with the HUD, a features list, a gesture table, a mermaid diagram with five "how it works" points, a measured-results table taken from `npm run bench`, testing, run-locally commands, privacy, limitations and project history. Each claim was checked against the code or a command's output. Wording was narrowed where the evidence was narrower. For example, "tested in Chromium and Edge only" replaced "Firefox should work", and the inference numbers now say they were measured on a still frame with no hand.
- `docs/ARCHITECTURE.md`: module map and dependency rules, one frame from capture to paint, coordinate spaces, the pinch ratio, the state machine as a mermaid state diagram with a table of what each defence prevents, air-controller rules, inference backends and threading, the engine/React split, the document model, settings, calibration, recording and the session file format.
- `docs/TESTING.md`: test counts per layer, the synthetic hand, the scenario builder with an example, how to add a scenario, the recorded-session workflow, the e2e setup (no-error fixture, real pixel checks, the fake camera and its limits), a table of bugs the tests found, CI, and **how to record the README GIF** (the README links there).
- `docs/PERFORMANCE.md`: the headless e2e numbers and a write-up of the latency-measurement bug.
- `npm run screenshot` (`scripts/screenshot.ts`) regenerates `docs/screenshot.png` from the running dev server.
- Small fixes found while writing the docs:
  - The demo's sun was partly hidden under the camera preview, so it moved left.
  - Replays showed "0.0 ms" inference in the HUD. `inferenceMs` is now optional, and replays show "–".
  - `App` re-rendered twice a second only to feed the HUD. `PerfHud` now subscribes itself.
  - `npm run check` now includes the Prettier check, as CI does.
- `npm run check`: lint, format, typecheck, 168 unit tests and build all pass. `npm run e2e`: 11 passed (30.5 s).

## Decisions made along the way

- **Git identity:** this machine has no git user configured. Commits use the name and email from the repo's existing history (`Dhyan-rao-10`), passed per command with `git -c`. No global or repo config was changed. No Claude co-author trailers (per your global instructions).
- `OVERNIGHT_BRIEF.md` is kept out of commits via `.git/info/exclude` (local only), so your private prompt doesn't land in the public repo.
- **TypeScript 6.0.x instead of 7.x:** typescript-eslint 8.74 requires `<6.1`.
- **Both MediaPipe wasm loader variants are shipped** (2 × 15 MB, 4.3 MB gzipped each). I verified the ES-module loader can't run on the main thread: tasks-vision 1.3.0 injects the loader as a classic `<script>` and only falls back to `import()` when `importScripts` throws, i.e. in module workers. That produced "ModuleFactory not set". So the classic variant serves the main thread and the module variant the (planned) worker. Each visitor downloads only one.

## Blocked / problems

- ~~Live camera loop not verified in a real browser (M4)~~ **Resolved in M7:** headless Playwright with Chromium's fake camera runs the whole camera → MediaPipe → pipeline path (main thread and worker).
- **GitHub Actions workflows can't be run from here** (no pushing, by your rule). They parse as YAML and use documented actions, but their first real run will be after you push.
