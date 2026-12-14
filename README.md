# Hand Gesture Whiteboard

**Draw in the air with your webcam: pinch your thumb and index finger to draw, and pinch a toolbar button to press it.** It runs entirely in the browser, and the video never leaves your device.

[![CI](https://github.com/Dhyan-rao-10/hand-gesture-whiteboard/actions/workflows/ci.yml/badge.svg)](https://github.com/Dhyan-rao-10/hand-gesture-whiteboard/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Live demo](https://dhyan-rao-10.github.io/hand-gesture-whiteboard/)** · No webcam? **[Watch it draw by itself](https://dhyan-rao-10.github.io/hand-gesture-whiteboard/?demo)**: a simulated hand replayed through the real gesture pipeline.

![The whiteboard near the end of the demo: a house, a sun and "hi" drawn hands-free, with the camera preview and performance overlay](docs/screenshot.png)

<!-- A real-hand GIF goes here. How to record it: docs/TESTING.md › "Recording the README GIF". -->

Most "air canvas" projects are a tutorial loop: a fingertip becomes a pen, a pixel threshold decides when it touches, and the result shakes and draws when you don't mean it to. This one treats that as an engineering problem. It has a filtered pointer, a gesture state machine that is tested against simulated tracking glitches, a toolbar you can use without touching the mouse, and measured numbers for all of it.

## Features

- **Pinch to draw.** Scale-invariant: it works near or far from the camera and with either hand, and it tolerates a rolled or tilted wrist (tested to ±30° roll and 45° tilt).
- **Fully hands-free toolbar.** Pinching a button presses it: pen, eraser, five colours, three sizes, undo, redo, clear, save. A stroke that passes over the toolbar never presses anything.
- **Steady lines without lag.** A [1€ filter](https://cristal.univ-lille.fr/~casiez/1euro/) tuned with a benchmark: 3× less jitter at rest, 11–27 ms of lag in motion.
- **No accidental strokes.** Hysteresis and debouncing: zero false strokes in the hover fixtures, where a plain threshold makes over 300 a minute.
- **A real document.** Vector strokes, undo/redo, a stroke eraser, an undoable Clear. Resizing the window rescales the drawing instead of wiping it. Export as PNG or SVG.
- **Mouse, pen and touch work too**, through the same code path.
- **Helpful when things go wrong:** clear messages for a denied or busy camera, "no hand in view" and "too dark" hints, and a live performance overlay (`H`).
- **Tunable on real hardware:** pinch sensitivity, smoothing, reach calibration, and a recorder that saves landmark sessions for regression tests.

| Gesture / key                  | Does                                     |
| ------------------------------ | ---------------------------------------- |
| Pinch (thumb + index) and move | Draw (or erase, with the eraser)         |
| Pinch on a toolbar button      | Press it (release over it, like a click) |
| `Ctrl+Z` / `Ctrl+Shift+Z`      | Undo / redo                              |
| `P` / `E`, `1`–`5`, `[` `]`    | Pen / eraser, colour, size               |
| `Ctrl+S` / `Ctrl+Shift+S`      | Save PNG / SVG                           |
| `H`                            | Performance overlay                      |

## How it works

```mermaid
flowchart LR
  CAM["Camera → MediaPipe<br/>Hand Landmarker<br/>(main thread or worker)"] --> P
  REP["Replay<br/>(recorded or synthetic)"] --> P
  subgraph P["Input pipeline (pure TypeScript, no DOM)"]
    direction LR
    G["Pinch ratio +<br/>pointer"] --> M["Camera → board<br/>mapping"] --> F["1€ filter"] --> S["Gesture state<br/>machine"]
  end
  S -->|"down / move / up"| A["Air controller"]
  MOUSE["Mouse / pen / touch"] --> D
  A -->|"air click"| T["Toolbar"]
  A --> D["Document<br/>(strokes, undo)"] --> R["Canvas renderer"]
```

1. **Pinch ratio.** The thumb–index distance is divided by the size of the palm triangle (wrist and the index and pinky knuckles), measured on MediaPipe's 3D world landmarks. The ratio doesn't change with distance from the camera, hand size or rotation, which a pixel threshold can't manage.
2. **Mapping.** A region in the middle of the camera frame, with the board's 16:9 shape, maps onto the whole board. That keeps scaling uniform and puts every edge of the board within reach without your hand leaving the frame. Reach calibration fits the region to where you can actually reach.
3. **1€ filter.** Its cutoff frequency rises with speed. Slow, careful movement gets heavy smoothing (no shake), and fast movement gets little (no lag). The pointer is the midpoint of thumb and index, which stays put as the fingers close.
4. **Gesture state machine.** A pinch starts below a ratio of 0.30 but only ends above 0.45, so a hand resting near the threshold can't flicker. It must hold for 30 ms to start and release for 80 ms to end, which bridges a misread frame or two. Tracking loss gets 200 ms of grace, and the "hook" drawn while the fingers open is trimmed.
5. **Off the hot path.** The engine lives outside React. The live stroke goes straight to a canvas layer, and React only re-renders when a stroke is committed or a tool changes. Inference can run in a Web Worker (`?worker` or Settings), with frames passed as transferable `ImageBitmap`s and dropped rather than queued while the worker is busy.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Measured results

From `npm run bench` (synthetic hands with known ground truth; full tables and method in [docs/PERFORMANCE.md](docs/PERFORMANCE.md)):

| What                                            | Plain threshold, raw pointer | This pipeline              |
| ----------------------------------------------- | ---------------------------- | -------------------------- |
| Pointer jitter, hand held still (default noise) | 5.3 units RMS                | **1.6** (3.3× steadier)    |
| Lag at 300 / 700 / 1500 units/s                 | 0 ms (but shaky)             | **27 / 16 / 11 ms**        |
| False strokes, hand resting near the threshold  | 158–310 per minute           | **0**                      |
| Strokes broken by a 1–5 frame tracking glitch   | every one (2 strokes)        | **none** (1.00 per stroke) |
| Pipeline compute per frame                      | –                            | **0.3 µs** median (Node)   |

In the browser (Chromium on a Ryzen 7 7840HS laptop, GPU delegate), hand-model inference took **6.4 ms** median on the main thread and 7.3 ms in the worker, on a 640×480 still frame with no hand in it. Real-camera frame rate, frame-to-ink latency and motion-to-photon latency are **still to be measured**. The HUD shows the first two, and [docs/PERFORMANCE.md](docs/PERFORMANCE.md) explains how to measure the last one.

## Testing

**168 unit and component tests (Vitest) + 11 end-to-end tests (Playwright)**, all runnable without a webcam:

- **Synthetic hands.** A generator builds MediaPipe-shaped landmarks from a pose (position, pinch, scale, roll, tilt, handedness) plus noise. Scenario scripts ("hover for 10 s", "draw a square, lose tracking for 3 frames", "pinch the eraser button") run through the exact code path the app uses, and the tests assert on the strokes that come out. Every scenario also runs through a naive single-threshold detector, so the tests show what the design prevents.
- **Recorded sessions.** The in-app recorder saves real landmark sessions. Drop them in `src/fixtures/recorded/` with the expected stroke count, and they become regression tests.
- **End to end** against the production build in headless Chromium, including the **live camera path** using Chromium's fake camera device: frames go through MediaPipe (main thread and worker), the hints and HUD work, and a denied camera explains itself.

Writing these tests found real bugs: a performance overlay that under-reported latency, a camera that stayed on if you pressed Stop while it was starting, and a camera-denied error that waited for a 7.8 MB download. See [docs/TESTING.md](docs/TESTING.md).

## Run it locally

Requires Node 22+.

```sh
npm install
npm run dev        # http://localhost:5173  (try ?demo, ?hud, ?worker, ?record)
npm run check      # lint, format, typecheck, unit tests, build
npm run e2e        # Playwright (downloads the hand model on first run)
npm run bench      # jitter / lag / false-stroke benchmark
npm run fixtures   # report on recorded sessions
```

## Privacy

Video is processed on your device by [MediaPipe Hand Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker/web_js) running in WebAssembly. Nothing is uploaded. The only network requests are for the app itself and the hand model (fetched from Google's model storage). Recordings contain landmark coordinates only and are saved only when you press Save.

## Limitations

- **Gesture thresholds were tuned on synthetic data.** The app was built without a webcam. It has since been tried with a real hand and works well on the default settings, but the thresholds haven't been tuned on recorded sessions yet. Sensitivity and smoothing are adjustable in Settings.
- **Tested in Chromium and Edge only.** Firefox and Safari haven't been tried. Expect rough edges in Safari: the worker path needs `OffscreenCanvas` with WebGL, and the latency metric uses `requestVideoFrameCallback`.
- **One hand at a time**, and the hand model's accuracy drops in poor light (the app says so).
- **Mid-air drawing is tiring** over long sessions: it's good for sketches and annotations, not for long writing.

## Project history

This started as a hackathon prototype: one 700-line React component on Create React App with legacy MediaPipe. It was rebuilt on the `overhaul` branch. [PLAN.md](PLAN.md) has the assessment of the original (what was wrong and why), the options considered, and the plan. [PROGRESS.md](PROGRESS.md) is the build log.

## License

[MIT](LICENSE). MediaPipe is Apache-2.0.
