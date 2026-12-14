# Architecture

How the app is put together, and why. The README has the short version. This document is for
someone about to change the code.

## Module map

```
src/
  input/     the gesture pipeline: geometry, mapping, 1€ filter, state machine, calibration
  board/     the drawing document: strokes, undo history, eraser, toolbar layout, air
             controller, canvas renderer, PNG/SVG export
  vision/    browser-facing sources of hand frames: camera, MediaPipe (main thread or worker),
             replay, session file format, low-light detection
  app/       WhiteboardEngine (wires everything together, outside React), settings, perf stats,
             camera preview drawing
  ui/        React components: App, board view, toolbar, notices, settings panel, HUD
  fixtures/  synthetic hand generator, scenario builder, test harness, metrics, the demo
tests/       Playwright end-to-end tests
scripts/     bench, fixture report, README screenshot
```

Dependencies point one way: `ui → app → (vision, board) → input`. Two rules keep the
interesting code testable:

- **`src/input` imports nothing from the DOM or React.** It runs unchanged in Node (unit tests,
  benchmark, fixture report) and in the browser.
- **`src/board` only touches the DOM in `renderer.ts` and `export.ts`.** The store, history,
  eraser geometry and air controller are plain TypeScript.

## One camera frame, start to finish

1. **Capture.** `CameraHandSource` (`vision/cameraSource.ts`) asks for one 640×480 user-facing
   stream and pulls frames with `requestVideoFrameCallback`, which fires once per new video
   frame and reports when it was captured. Without it, the source falls back to
   `requestAnimationFrame` plus a `currentTime` check.
2. **Inference.** The frame goes to an `InferenceBackend` (`vision/inference.ts`): MediaPipe's
   HandLandmarker in VIDEO mode, `numHands: 1`, either on the main thread or in a module worker.
   The result is a `HandFrame` (`input/types.ts`): 21 normalised image landmarks, 21 world
   landmarks in metres, handedness, a score, and timing for the HUD.
3. **Pipeline.** `GesturePipeline.process(frame)` (`input/pipeline.ts`):
   pick the most confident hand → pointer point (thumb/index midpoint) → map camera to board →
   1€ filter → clamp to the board → pinch ratio → gesture state machine. It returns the filtered
   pointer, the phase (`absent`, `hover`, `pressing`) and zero or more `down` / `move` / `up`
   events.
4. **Routing.** `AirController.handle()` (`board/airController.ts`) sends the events either to a
   toolbar button (an "air click") or to the `BoardStore` as a stroke.
5. **Side work** in `WhiteboardEngine.handleFrame` (`app/engine.ts`): the camera hints
   (no hand, too dark), a calibration step if one is running, a recording if one is running,
   and the picture-in-picture preview.
6. **Paint.** The engine's `requestAnimationFrame` loop draws the live stroke and cursor if
   anything changed, and records frame→ink latency as `performance.now()` at paint time minus
   the frame's capture time.

A replay (`ReplayHandSource`) enters at step 3 with recorded or synthetic frames. Nothing
after that point can tell the difference, which is why the demo, the fixture tests and the
benchmark all exercise the code that real use runs.

## Coordinate spaces

| Space               | Units                                  | Where it's used                                 |
| ------------------- | -------------------------------------- | ----------------------------------------------- |
| Image landmarks     | 0–1 of the **unmirrored** camera frame | MediaPipe output; pointer point                 |
| World landmarks     | metres, centred on the hand            | Pinch ratio (3D, so rotation doesn't change it) |
| Region of interest  | 0–1 of the **mirrored** frame          | `Roi {cx, cy, w}`; calibration                  |
| Board               | 1920 × 1080 board units                | Strokes, toolbar layout, filter, eraser, export |
| CSS / device pixels | the board's letterboxed size × DPR     | Renderer transform only                         |

Everything that persists or gets tested is in board units, so resizing the window only changes
the renderer's transform. The original app stored pixels on a canvas and lost the drawing on
every resize.

**Mapping** (`input/mapping.ts`). The region of interest stores only its centre and width; its
height is derived so the region has the board's 16:9 shape **in camera pixels**. The mapping is
then a uniform scale (no stretching), mirrored so moving your hand right moves the cursor right.
The default region is the central 70% of the frame width, which leaves a margin so you can
reach every board edge without your hand leaving the frame. If the derived height doesn't fit,
the region shrinks uniformly and shifts back inside the frame.

## Pinch ratio

`pinchRatio()` in `input/geometry.ts` divides the thumb-tip-to-index-tip distance by the palm
size: the mean edge of the triangle formed by the wrist and the index and pinky knuckles
(landmarks 0, 5, 17). Those joints are rigid relative to each other, so the yardstick doesn't
change as the fingers move. Measured on world landmarks, the ratio doesn't depend on distance
from the camera, hand size, handedness or wrist rotation. If world landmarks are missing, it
uses image landmarks with x and z scaled by the aspect ratio. The original app compared a raw
distance in canvas pixels, scaled differently in x and y, against `40`.

Typical values: about 0.15 with the finger pads touching, 1.0 or more for an open hand.

## Gesture state machine

`input/gestureMachine.ts`, configured by `GestureConfig` in `input/config.ts`.

```mermaid
stateDiagram-v2
  [*] --> absent
  absent --> hover: hand appears
  hover --> pressPending: ratio < enter (0.30)
  pressPending --> hover: ratio ≥ enter
  pressPending --> pressed: held 30 ms → down
  pressed --> pressed: ratio ≤ exit → move
  pressed --> releasePending: ratio > exit (0.45)
  releasePending --> pressed: ratio ≤ exit → replay buffered moves
  releasePending --> hover: held 80 ms → up (tail dropped)
  pressed --> lost: hand disappears
  lost --> pressed: back within 200 ms, still pinched
  lost --> hover: back, but open → up
  lost --> absent: 200 ms grace expires → up
  releasePending --> absent: hand disappears → up
  hover --> absent: hand disappears
  pressPending --> absent: hand disappears
```

Each defence targets one failure:

| Mechanism                          | Failure it prevents                                                      |
| ---------------------------------- | ------------------------------------------------------------------------ |
| Hysteresis (enter 0.30, exit 0.45) | A ratio resting near one threshold flickering the pen on and off         |
| Press debounce (30 ms)             | A single misread frame drawing a dot                                     |
| Release debounce (80 ms)           | One or two dropped frames splitting a stroke                             |
| Tail trimming                      | The "hook" drawn while the fingers open; held-back points are dropped    |
| Loss grace (200 ms)                | A brief tracking loss ending a stroke; a long one ends it without a jump |
| Anchor at press start              | The stroke starting late, wherever the pointer was after the debounce    |

The `down` event uses the point where the pinch **began**, not where it was confirmed. Settings
change `enter`/`exit` in pairs (five levels, always 0.15 apart) so the band never collapses.

## Air controller

`board/airController.ts` decides what a pinch means, using the toolbar's layout in board units
(`board/toolbarLayout.ts`):

- A pinch that **starts** over a button presses it. Releasing over the **same** button
  activates it, like a mouse click. Sliding off cancels.
- A pinch that starts anywhere else draws, even if the stroke later crosses the toolbar. A long
  stroke can never press a button by accident.
- A stroke ended by tracking loss never activates a button: only a real release does.
- Hover feedback (which button is under the cursor) shows only while not drawing.

Mouse, pen and touch go straight to the same `BoardStore.begin / extend / end` calls through
pointer events, and the toolbar is ordinary `<button>`s, so every input method draws the same
way.

## Inference and threading

`vision/inference.ts` defines `InferenceBackend { mode, delegate, detect(video, ts), close() }`.

- **`MainThreadBackend`** calls `detectForVideo` synchronously inside the video-frame callback.
  It is the default.
- **`WorkerBackend`** creates `inference.worker.ts` as a module worker. Each frame becomes an
  `ImageBitmap` that is **transferred** (zero-copy). While a frame is in flight, new frames are
  **dropped**, not queued, so a slow model makes the frame rate fall instead of the latency
  grow. The message protocol is typed in `vision/workerProtocol.ts`.
- `createInferenceBackend` tries the worker when asked (Settings or `?worker`) and falls back to
  the main thread if workers or `OffscreenCanvas` are missing, the worker fails to load the
  model, or it doesn't answer within 30 s.
- Both backends try the **GPU** delegate first and fall back to **CPU**. The HUD's "Inference
  on" row shows which combination is active.

**Two copies of the MediaPipe wasm loader are shipped.** In tasks-vision 1.3.0 the main thread
needs the classic-script loader and a module worker needs the ES-module one. A small Vite plugin
in `vite.config.ts` copies both from `node_modules` into `dist/mediapipe/wasm/`, so the runtime
version always matches the npm package. Each visitor downloads only the one they use. The model
(`hand_landmarker.task`, 7.8 MB) comes from Google's versioned storage URL; set
`VITE_HAND_MODEL_URL` to self-host it.

**Starting the camera** opens the camera and loads the model in parallel, but a camera error
(denied, missing, busy) is reported as soon as it happens, without waiting for the model. A
model that finishes loading after that is closed. `stop()` during start is honoured: the camera
is released when `getUserMedia` resolves. Errors are typed (`StartError` kinds in
`vision/source.ts`), and each has a user-facing explanation.

## Engine and React

`WhiteboardEngine` (`app/engine.ts`) owns the sources, pipeline, air controller, store, renderer
and perf stats. It is created once and lives outside React. React reads from it through
`useSyncExternalStore` on four small channels, each of which changes rarely:

| Channel          | Changes when                                       |
| ---------------- | -------------------------------------------------- |
| `store` snapshot | A stroke is committed, undo/redo, tool/colour/size |
| `engine` status  | Mode, phase, hovered/pressed button, hints, toasts |
| `settings`       | A setting changes                                  |
| `perf`           | Twice a second while a source runs (HUD only)      |

The live stroke, the cursor and the eraser's pending set change 30–60 times a second. They are
read directly by the renderer, so **React does not re-render per frame**. Only the HUD component
subscribes to `perf`, so the rest of the tree doesn't re-render for it either.

**Renderer** (`board/renderer.ts`): two stacked canvases, both drawn in board units through one
transform.

- **ink**: committed strokes. A newly appended stroke is drawn incrementally. Undo, erase,
  clear and resize redraw it in full from the vector model.
- **live**: the stroke in progress plus the cursor, cleared and redrawn only when they change.

Strokes are constant-width with round caps, smoothed with midpoint quadratic curves
(`board/path.ts`). The same path code produces the SVG export, so the export matches the screen.

## Document model

- A `Stroke` is `{id, color, width, points, bounds}`: `points` is a flat `[x0, y0, x1, y1, …]`
  array in board units, and `bounds` lets the eraser skip strokes quickly. Input points closer
  than 1.5 units to the previous one are dropped.
- `History<T>` (`board/history.ts`) keeps up to 200 immutable snapshots. Each snapshot is a new
  array that shares stroke objects with the previous one, so this is cheap, and every operation
  (draw, erase, clear) is undoable by construction, with no inverse commands to get wrong.
- The **eraser** is a stroke eraser. While you drag, every stroke its path comes within
  `26 + width/2` units of is hidden. On release they are removed in one undoable step.
- **Clear** is undoable too, and offers an Undo toast. The offer is withdrawn as soon as the board
  changes again, so a late click can't undo the wrong thing.
- **Export**: PNG at the board's resolution (1920×1080) with its background colour, or SVG built from the
  same path commands as the canvas.

## Settings, calibration and recording

- **Settings** (`app/settings.ts`): pinch sensitivity and smoothing (five levels each; level 3
  is the tested default), worker inference, and the calibrated region. Stored in `localStorage`
  under `hand-gesture-whiteboard:settings:v1`, parsed defensively (corrupt or out-of-range values
  fall back to defaults), and applied to the running pipeline immediately.
- **Reach calibration** (`input/calibration.ts`): for 5 s you sweep your hand around the area you
  can comfortably reach, with drawing and air clicks switched off. The outer 3% of samples on
  each axis are trimmed (one misdetection can't stretch the region), then `fitRoi` fits a 16:9
  region inside what's left. It needs at least 45 samples.
- **Recorder**: up to 120 s of `HandFrame`s, saved as JSON. Stopping the camera saves a recording
  in progress instead of losing it.

### Session file format

`vision/session.ts` defines `hand-session` version 1. It holds landmarks only, never video:

```jsonc
{
  "format": "hand-session",
  "version": 1,
  "createdAt": "2026-12-07T10:00:00.000Z",
  "width": 640,
  "height": 480,
  "expect": { "strokes": 3 }, // optional; enforced by the recorded-session tests
  "frames": [
    // t in ms; per hand: handedness, score, 21×3 image landmarks, optional 21×3 world landmarks
    { "t": 0, "hands": [{ "h": "R", "s": 0.97, "lm": [0.51, 0.62, 0, "…"], "w": ["…"] }] },
  ],
}
```

`decodeSession` validates everything (format, version, array lengths, finite numbers) and throws
a `SessionFormatError` with a readable message, which the Settings panel shows.

## Test hooks

`App.tsx` exposes a read-only handle on `window.__whiteboard` (stroke count, status, engine) that
the Playwright tests use to wait for state instead of sleeping. It's typed structurally in
`tests/global.d.ts`, so the e2e project doesn't need to compile the app.
