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
| M6 Calibration & settings | ⏳ next                  |
| M7 E2E + deploy           | —                        |
| M8 Presentation           | —                        |

## Next step

M6: calibration and settings. A settings panel (pinch sensitivity, smoothing, worker inference toggle) persisted to localStorage; reach calibration (sweep the hand for 3 s, `fitRoi` to the swept box) persisted too; the recorder (`?record`: record N seconds of landmarks, download as a `hand-session` JSON) and `npm run fixtures` (replays every file in `src/fixtures/recorded/` and prints strokes/false strokes, so you can re-tune on real data).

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

## Decisions made along the way

- **Git identity:** this machine has no git user configured. Commits use the name and email from the repo's existing history (`Dhyan-rao-10`), passed per command with `git -c`. No global or repo config was changed. No Claude co-author trailers (per your global instructions).
- `OVERNIGHT_BRIEF.md` is kept out of commits via `.git/info/exclude` (local only), so your private prompt doesn't land in the public repo.
- **TypeScript 6.0.x instead of 7.x:** typescript-eslint 8.74 requires `<6.1`.
- **Both MediaPipe wasm loader variants are shipped** (2 × 15 MB, 4.3 MB gzipped each). I verified the ES-module loader can't run on the main thread: tasks-vision 1.3.0 injects the loader as a classic `<script>` and only falls back to `import()` when `importScripts` throws, i.e. in module workers. That produced "ModuleFactory not set". So the classic variant serves the main thread and the module variant the (planned) worker. Each visitor downloads only one.

## Blocked / problems

- **Live camera loop not yet verified in a real browser (M4):** the in-app browser pane is hidden overnight, which suspends animation-frame and video-frame callbacks. The model itself was verified in M1. Planned workaround: a Playwright e2e test with `--use-fake-device-for-media-stream` (M7).
