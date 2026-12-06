# PROGRESS

> If you are resuming (after context compaction or a pause), re-read PLAN.md and this file first, then continue from **Next step**.

## Status

| Milestone                 | State                    |
| ------------------------- | ------------------------ |
| Plan (Phases 1–3)         | ✅ committed (`PLAN.md`) |
| M0 Scaffold               | ✅ done                  |
| M1 Vertical slice         | ✅ done                  |
| M2 Gesture engine         | ⏳ next                  |
| M3 Document model         | —                        |
| M4 Hands-free UI          | —                        |
| M5 Performance            | —                        |
| M6 Calibration & settings | —                        |
| M7 E2E + deploy           | —                        |
| M8 Presentation           | —                        |

## Next step

M2: the scenario test suite. Fixture-replay tests through the full pipeline (hover jitter, borderline hover in the hysteresis band, dropouts mid-stroke, tracking loss, air-click, left hand, scale and roll), metric helpers (false strokes, strokes per intended stroke, endpoint error), and gesture-machine unit tests for every transition.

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
- **Verified in a real browser (Edge via the in-app pane, dev server):** the demo draws 13 strokes and makes 3 air-clicked colour changes. The real MediaPipe path loads on the main thread with the GPU delegate: model load 766 ms, median inference 6.4 ms on a blank 640×480 frame on this machine (a gaming laptop, so not representative of a mid-range target).
- Tests: 38 passing (One-Euro, geometry invariance, mapping, App component with mouse drawing + undo/redo).

## Decisions made along the way

- **Git identity:** this machine has no git user configured. Commits use the name and email from the repo's existing history (`Dhyan-rao-10`), passed per command with `git -c`. No global or repo config was changed. No Claude co-author trailers (per your global instructions).
- `OVERNIGHT_BRIEF.md` is kept out of commits via `.git/info/exclude` (local only), so your private prompt doesn't land in the public repo.
- **TypeScript 6.0.x instead of 7.x:** typescript-eslint 8.74 requires `<6.1`.
- **Both MediaPipe wasm loader variants are shipped** (2 × 15 MB, 4.3 MB gzipped each). I verified the ES-module loader can't run on the main thread: tasks-vision 1.3.0 injects the loader as a classic `<script>` and only falls back to `import()` when `importScripts` throws, i.e. in module workers. That produced "ModuleFactory not set". So the classic variant serves the main thread and the module variant the (planned) worker. Each visitor downloads only one.

## Blocked / problems

- None yet.
