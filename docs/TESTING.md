# Testing

Everything here runs without a webcam. The test suite is built around one idea: **a hand is
just a sequence of landmark frames**. If the app can't tell a recorded or synthetic sequence
from a live camera, then tests, the benchmark and the no-webcam demo all exercise the code
that real use runs.

```sh
npm test            # 168 unit and component tests (Vitest, ~5 s)
npm run e2e         # 11 end-to-end tests on the production build (Playwright, ~30 s)
npm run bench       # synthetic benchmark, see PERFORMANCE.md
npm run fixtures    # report on recorded sessions
npm run check       # lint, format check, typecheck, unit tests, build
```

## What is tested where

| Layer                    | Files                         | Tests | What it covers                                                                                                              |
| ------------------------ | ----------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------- |
| Gesture pipeline (unit)  | `src/input/*.test.ts`         | 55    | 1€ filter, pinch-ratio invariance, mapping and its inverse, every state-machine transition, calibration                     |
| Gesture scenarios        | `src/input/scenarios.test.ts` | 25    | Whole sequences through pipeline → air controller → board, against ground truth and a naive baseline                        |
| Document model           | `src/board/*.test.ts`         | 27    | History limits, eraser geometry, path smoothing, SVG export, toolbar hit areas, store behaviour                             |
| Vision (no browser APIs) | `src/vision/*.test.ts`        | 24    | Camera error classification, worker backend with a fake worker, low-light detector, session file format                     |
| Engine                   | `src/app/*.test.ts`           | 23    | Toasts, camera start/stop races, hints, calibration, recording, settings parsing and persistence                            |
| Fixture tooling          | `src/fixtures/*.test.ts`      | 7     | Benchmark metrics, recorded-session evaluation                                                                              |
| React components (jsdom) | `src/ui/App.test.tsx`         | 7     | Mouse drawing, undo/redo, Clear toast, denied camera, settings, session replay                                              |
| End to end (Chromium)    | `tests/*.spec.ts`             | 11    | Production build: pixels on the canvas, the full demo, resize, settings across reloads, live camera path with a fake device |

## Synthetic hands

`src/fixtures/synthHand.ts` builds a MediaPipe-shaped observation (21 image landmarks and 21
world landmarks) from a pose:

- position (where the pointer should land on the board),
- pinch closure (0 = open, 1 = fingertips together),
- scale (hand size or distance from the camera),
- roll (in-plane rotation) and tilt (out of plane),
- handedness,
- Gaussian noise on both landmark sets (default 1.2 px at 640×480).

It is a test instrument, not a realistic hand. It gets right the geometry the pipeline depends
on (the palm triangle, the thumb and index tips, how the pinch closes) and lets a test control
every nuisance variable. `pinchForRatio(0.4)` inverts the model, so a scenario can say "hold a
pinch ratio of 0.40" directly. Randomness comes from a seeded PRNG (`fixtures/rng.ts`), so every
run on every machine produces the same frames.

## Scenarios

`ScenarioBuilder` (`src/fixtures/scenario.ts`) scripts a synthetic user in board coordinates and
records what they **meant** at every frame (the ground truth):

```ts
const s = new ScenarioBuilder({ seed: 1 })
  .at({ x: 650, y: 250 }) // hand here, open
  .moveTo({ x: 700, y: 300 }, 250) // minimum-jerk reach
  .pinchTo(1) // close the pinch (130 ms)
  .path(SQUARE.slice(1, 3), 700) // trace at 700 units/s
  .glitch('open', 2) // two frames misread as open
  .path(SQUARE.slice(3), 700)
  .pinchTo(0) // open
  .build(); // { frames, truth }

expect(runFrames(s.frames).strokes).toHaveLength(1);
expect(naiveStrokeCount(s.frames)).toBe(2);
```

Other steps: `hold(ms)`, `setPinch(p)`, `follow(t => point, ms)` for time-parametrised paths,
`stroke(points)` (pinch, trace, release, settle), `lose(ms)` (hand out of view) and
`wander(ms, wobble)` (idle hand drift).

`runFrames` (`src/fixtures/harness.ts`) runs the frames through exactly what the app uses:
`GesturePipeline` → `AirController` → `BoardStore`. Only rendering is skipped. Each scenario
also runs through `naiveStrokeCount`, a single threshold on the same pinch ratio with no
hysteresis or debouncing, which is roughly what a tutorial implementation does. Asserting on
both shows what each defence buys.

The scenarios cover:

- **False triggers:** 10 s of jittery hovering, 20 s resting at ratio 0.40 (inside the
  hysteresis band), a hand entering and leaving the frame.
- **Drawing:** start and end points within 30 units, mean path error under 12 units, a dot from
  a pinch without movement, no hook at the end of a stroke.
- **Glitches:** one or two frames misread as open, three or five frames with no hand. Each is
  one stroke for the pipeline and two for the naive detector. A long loss ends the stroke where
  the hand vanished, without a line jumping to where it came back.
- **Invariance:** left hand, 0.6× and 1.6× scale, ±30° roll, 45° tilt, a 16:9 camera, 2.5 px
  noise.
- **Hands-free toolbar:** an air click, sliding off to cancel, a stroke crossing the toolbar
  without pressing anything, the eraser as one undoable step.
- **The demo session:** the `?demo` script draws 13 strokes and makes 3 colour changes.

### Adding a scenario

1. Write it in `src/input/scenarios.test.ts` with the builder, in board coordinates (the board is
   1920×1080; the toolbar's buttons are in `toolbarItem(id)`).
2. Assert on `runFrames(...)` results: `strokes`, `activations` (toolbar presses) or the store's
   state. Prefer ground-truth helpers (`intendedStrokes`, `intendedPaths`) to hand-counted
   numbers.
3. If it documents a failure mode, also assert what `naiveStrokeCount` does, so the test explains
   why the design exists.

## Recorded sessions (real data)

The synthetic hand can't tell you how noisy MediaPipe is on a real camera, or where a real
pinch's ratio sits. Recorded sessions can:

1. `npm run dev`, start the camera, open **Settings** (or use `?record`) and press **Record hand
   session**. Do one thing per clip. Saving downloads `hand-session-<date>.json` (landmarks
   only, no video; format in [ARCHITECTURE.md](ARCHITECTURE.md#session-file-format)).
2. Add `"expect": { "strokes": N }` at the top level and drop the file in
   `src/fixtures/recorded/`.
3. `npm test` now replays it through the pipeline and enforces the expectation
   (`src/fixtures/recorded.test.ts`).
4. `npm run fixtures` prints each clip's strokes, air clicks and pinch-ratio percentiles. Use
   `--enter 0.32 --exit 0.47`, `--sensitivity 1..5` or `--smoothing 1..5` to try other settings
   before changing `src/input/config.ts`.

The folder is empty in the repository because no webcam was available while building this.
Recording five clips (hover, three strokes, a word, left hand, dim light) is the most useful
thing to do next; see `src/fixtures/recorded/README.md`.

You can also replay a recording in the app: **Settings › Replay a session…**. The badge says
"Recorded session".

## End-to-end tests (Playwright)

`playwright.config.ts` builds the app and serves `dist/` with `vite preview` on port 4174, so the
tests cover the real bundle, including the copied MediaPipe wasm and the worker chunk.

- **No-error fixture.** `tests/helpers.ts` wraps `test` with an automatic fixture that fails any
  test whose page logs an error or throws. A test that expects an error (the denied camera)
  removes it explicitly.
- **Real pixels.** `inkPixels()` counts dark pixels on the ink canvas, so "it drew" means it was
  painted, not just stored.
- **The test handle.** `window.__whiteboard` gives the stroke count, the engine status and perf
  stats, so tests wait for state instead of sleeping.
- **Live camera, headless.** Chromium runs with `--use-fake-device-for-media-stream` and
  `--use-fake-ui-for-media-stream`. Its fake camera produces a moving test pattern, which goes
  through `getUserMedia`, MediaPipe (main thread, and the worker in a second test) and the
  pipeline. That proves frames flow, the "no hand in view" hint appears and the HUD shows live
  numbers. It can't prove drawing works with a real hand, because the pattern isn't a hand. The
  fixture tests cover that. The main-thread test also checks that frame→ink latency is at least
  the inference time, which guards the latency measurement itself.

Headless Chromium renders WebGL in software, so these tests run at about 5 fps with about
155 ms inference. Those numbers say nothing about real hardware.

The first run downloads the hand model (7.8 MB) from Google's storage.

### Bugs these tests found

| Bug                                                                                      | Found by                         |
| ---------------------------------------------------------------------------------------- | -------------------------------- |
| A denied camera showed "Something went wrong" (a `DOMException` isn't always an `Error`) | Camera-denied component test     |
| The HUD reported 5 ms frame→ink latency with 159 ms inference (wrong clock)              | Live-camera e2e invariant        |
| A denied camera waited for the 7.8 MB model download before saying so                    | Camera-denied e2e time limit     |
| Pressing Stop while the camera was starting left the camera on                           | Engine and source race tests     |
| A scenario's stroke ended before the 80 ms release was confirmed                         | Scenario tests (fixture bug)     |
| The benchmark showed identical lag at every speed (segments shorter than a frame)        | Reviewing the first bench output |
| Resizing to 768 px made the board overflow                                               | Browser check (M3)               |

## CI

`.github/workflows/ci.yml` runs on pushes and pull requests:

1. **check:** `npm ci`, lint, format check, typecheck (app, worker and Node configs), unit tests,
   build, then the benchmark into the job summary.
2. **e2e** (after check): installs Chromium, runs `npm run e2e`, uploads the HTML report.

`.github/workflows/deploy.yml` builds, tests and publishes `dist/` to GitHub Pages on pushes to
`master` or `main`.

## Recording the README GIF

The README has a placeholder for a short GIF of a real hand. It needs a webcam, so it hasn't
been made yet. To make one:

1. `npm run build && npx vite preview`, open it, press **Start camera**. Clear the board.
2. Record the browser window with a screen recorder (ScreenToGif on Windows, Kap on macOS, OBS
   anywhere). Keep the camera preview visible: it shows the hand, the mapped region and the
   pinch meter, which is what makes the GIF convincing.
3. About 8 seconds: write a short word, pinch a colour button, draw a shape, pinch **Undo**,
   pinch **Redo**.
4. Convert to a GIF under about 5 MB:

   ```sh
   ffmpeg -i clip.mp4 -vf "fps=15,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" -loop 0 docs/demo.gif
   ```

5. In `README.md`, replace the `<!-- A real-hand GIF goes here … -->` comment with
   `![Drawing with a pinch, then pressing toolbar buttons hands-free](docs/demo.gif)`.

To refresh the still screenshot (`docs/screenshot.png`) after a UI change, run `npm run dev` and
then `npm run screenshot`. It captures the synthetic demo near its end with the HUD open.
