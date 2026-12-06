# PROGRESS

> If you are resuming (after context compaction or a pause), re-read PLAN.md and this file first, then continue from **Next step**.

## Status

| Milestone                 | State                    |
| ------------------------- | ------------------------ |
| Plan (Phases 1–3)         | ✅ committed (`PLAN.md`) |
| M0 Scaffold               | ✅ done                  |
| M1 Vertical slice         | ⏳ next                  |
| M2 Gesture engine         | —                        |
| M3 Document model         | —                        |
| M4 Hands-free UI          | —                        |
| M5 Performance            | —                        |
| M6 Calibration & settings | —                        |
| M7 E2E + deploy           | —                        |
| M8 Presentation           | —                        |

## Next step

M1: implement `src/input` (types, geometry, oneEuro, mapping), the vision source (HandLandmarker on the main thread), the board model and renderer, and the replay demo source. Add unit tests for geometry, mapping and the One-Euro filter.

## Log

### M0 Scaffold

- Removed CRA (`react-scripts`), legacy `@mediapipe/hands`, `camera_utils`, `drawing_utils`, `react-webcam` and all CRA boilerplate files.
- New stack: Vite 8, React 19.3, TypeScript 6.0 (strict, `noUncheckedIndexedAccess`), Vitest 5, ESLint 10 flat config with typescript-eslint and react-hooks, Prettier, Playwright (installed, used in M7).
- `@mediapipe/tasks-vision` pinned to `1.3.0`. The wasm runtime is self-hosted via a small Vite plugin in `vite.config.ts` (serves from node_modules in dev and emits to `dist/mediapipe/wasm/` in build).
- MIT LICENSE, `.gitattributes` (LF), CI workflow (`.github/workflows/ci.yml`: lint, format check, typecheck, test, build).
- `npm run lint`, `format:check`, `typecheck`, `test`, `build`: all pass.

## Decisions made along the way

- **Git identity:** this machine has no git user configured. Commits use the name and email from the repo's existing history (`Dhyan-rao-10`), passed per command with `git -c`. No global or repo config was changed. No Claude co-author trailers (per your global instructions).
- `OVERNIGHT_BRIEF.md` is kept out of commits via `.git/info/exclude` (local only), so your private prompt doesn't land in the public repo.
- **TypeScript 6.0.x instead of 7.x:** typescript-eslint 8.74 requires `<6.1`.
- **Only the ES-module wasm variant is shipped** (15 MB, 4.3 MB gzipped). It must be verified to load on the main thread in a real browser (planned in M1/M5).

## Blocked / problems

- None yet.
