# PLAN: hand-gesture-whiteboard overhaul

> **TL;DR**
>
> 1. **Verdict:** today this is a hackathon prototype of one of the most-cloned beginner computer-vision projects on GitHub (about 3,300 "air canvas" repos). It runs, but its gesture logic misfires by design, it has no tests that pass, CI would fail, and the README is still Create React App boilerplate.
> 2. **Direction:** keep the idea but rebuild it as a **hands-free whiteboard on top of a tested, measured gesture-input pipeline** (1€ filtering, a hysteresis state machine, scale-invariant pinch, calibrated camera-to-board mapping, inference off the main thread). Recorded landmark sessions drive the CI tests and a no-webcam live demo.
> 3. **Why:** none of the comparable repos I inspected has tests, CI or measured latency or false-trigger numbers. That engineering layer is what separates this from the tutorial clones, and it is what you can talk about in an interview. The scope is finishable.
> 4. **Not chosen:** a presenter-annotation pivot (more surface area, more risk) and abandoning the project (the idea is sound; the execution is the problem).
> 5. **Time:** about 45–50 focused hours (≈ 6 weeks at 8 h/week) if you built it yourself. Milestones M0–M8 were built overnight on the local `overhaul` branch. The stretch goals S1–S2 were not. See PROGRESS.md, and §3.8 for where the build differs from this plan.

---

## 0. Assumptions about you (the brief left these blank)

| Field              | Assumed value                                                         | Why it matters                                                                          |
| ------------------ | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Skills             | Intermediate JavaScript/React and Python; little or no TypeScript yet | The plan uses TypeScript. It is a small step from JS and a strong signal for SWE roles. |
| Time after tonight | ~8 h/week for 6 weeks (≈ 48 h)                                        | Sizes the milestones and the cut list.                                                  |
| Goal               | General SWE internships (front-end leaning, some CV interest)         | Favour engineering depth (testing, architecture, measurement) over ML novelty.          |

If any of these are wrong, see **Decisions for me** at the end.

### Assumptions I made (running list)

- **A1.** The profile defaults above.
- **A2.** **MIT licence.** It is the most common choice for portfolio projects; you can change it in one file.
- **A3.** **Keep the repo name** `hand-gesture-whiteboard` for now. It is descriptive and searchable. A rename is listed as a decision.
- **A4.** **Rewrite in place** on the `overhaul` branch and keep the git history. The hackathon-to-engineered story is a positive.
- **A5.** **TypeScript 6.0.x, not 7.x.** TS 7.0.2 is `latest` on npm, but `typescript-eslint` 8.74 declares `typescript: >=4.8.4 <6.1.0` (checked with `npm view`, 2026-12-07). The boring, compatible choice wins.
- **A6.** **Gesture thresholds** (pinch enter/exit ratios, debounce times) start from geometric reasoning and synthetic fixtures, because I have no webcam. They must be re-tuned on real recordings. A recorder is built in for that.
- **A7.** **The live demo's replay is synthetic landmark data** until you record a real session. It is labelled as such in the UI and the README. Passing synthetic data off as real would be dishonest.
- **A8.** **Marker look over pressure look:** strokes are constant-width, round-capped and smoothed (midpoint quadratic curves) rather than pressure-simulated (e.g. `perfect-freehand`). A whiteboard marker is constant-width, and it keeps the renderer explainable and dependency-free.
- **A9.** **A fixed 16:9 logical board** (1920×1080 units) that is letterboxed in the window. Resizing then only rescales, never re-flows or wipes the drawing.
- **A10.** **Self-host the MediaPipe wasm** from `node_modules` at build time (versions can never drift). The `.task` model is fetched from Google's versioned storage URL (`float16/1`).
- **A11.** _(added during M5)_ **1€ defaults changed to `minCutoff 0.5, beta 0.01`** from the first guess (1.2 / 0.004), because `npm run bench` showed the old values were dominated: less jitter at rest _and_ less lag at every speed. Tuned on synthetic noise, so re-check on real recordings (see `docs/PERFORMANCE.md`).
- **A12.** _(added during M5)_ **Worker inference is opt-in** (`?worker`, later a setting). It works in Chromium with the GPU delegate, but whether it beats the main thread can only be judged with a real camera.

---

## Phase 1: Honest assessment

### 1.1 What the project is today

A single React component (`src/App.js`, 702 lines) built with Create React App. It uses the legacy `@mediapipe/hands` solution. The index fingertip is the cursor, a thumb–index pinch draws, and "fist" clears the board. A sidebar has brush size, colour, a smoothing slider, an eraser checkbox, and Clear/Save/Test buttons.

### 1.2 Verification of the earlier review

Legend: ✅ verified as stated · ⚠️ partly right / corrected · ➕ new finding. "Verified" means I read the code, ran the command, or found a source. I could **not** run it with a webcam, so runtime behaviour is inferred from code.

| #   | Claim                                                                          | Status | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | ~700-line single component, CRA, React 19, legacy `@mediapipe/hands`           | ✅     | `wc -l src/App.js` → 702. `react-scripts 5.0.1`, `react ^19.2.0`, `@mediapipe/hands ^0.4.1675469240`, plus `camera_utils`, `drawing_utils`, `react-webcam`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2   | ~100 lines of dead smoothing code; slider only changes Catmull-Rom sampling    | ✅➕   | `applySmoothing` + `drawOnCanvas` (lines 52–145) are never called. The build's ESLint reports `'drawOnCanvas' is assigned a value but never used`. The slider only sets the spline `step` (line 417). **Worse:** Catmull-Rom is an _interpolating_ spline that passes through every noisy point, so the live path does **no jitter filtering at all**, and the cursor is the raw landmark.                                                                                                                                                                                                                                                                                                                                                                                                      |
| 3   | "Fist" actually = fingertips below wrist; runs every frame; wipes with no undo | ✅➕   | Lines 307–318 test landmarks 8/12/16/20 `y >= wrist.y` (thumb ignored), every frame, then `clearDrawingCanvas()`. ➕ That function resets `isDrawingRef` but not the React `isDrawing` state, so the status pill can stay on "Drawing".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 4   | Pinch threshold in canvas pixels                                               | ✅➕   | `distance < 40` (line 264) in drawing-canvas pixels. ➕ x is scaled by canvas _width_ and y by canvas _height_, so the distance is also **anisotropic**: on a wide canvas a horizontal finger gap counts for more than a vertical one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 5   | Window resize wipes the drawing; raster only; no undo                          | ✅➕   | ResizeObserver assigns `canvas.width/height` (lines 364–368), which clears the bitmap. ➕ `drawCursor` also reassigns the cursor canvas size **every frame** (lines 155–156), reallocating it ~30×/s.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 6   | Processed at 250×250, camera at 320×240, full frame → full canvas              | ⚠️➕   | More precisely, **two camera streams are opened**. `react-webcam` calls `getUserMedia(320×240)`, then `camera_utils`' `Camera.start()` calls `getUserMedia({width:250,height:250})` again and overwrites `video.srcObject` (confirmed in `node_modules/@mediapipe/camera_utils/camera_utils.js`: `a.video.srcObject=b`). The model therefore sees whatever the device returns for a 250×250 "ideal" constraint. The preview canvas is a fixed 250×250 (a squashed 4:3 image). The full frame maps to the full canvas (lines 183–189), which stretches non-uniformly and makes edges unreachable because landmarks at the frame edge are where the hand leaves the frame. ➕ The camera effect has no cleanup (`camera.stop()` is never called) and double-starts under React StrictMode in dev. |
| 7   | Not hands-free                                                                 | ✅     | Eraser, colour, clear and save are mouse-only controls.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 8   | Debug leftovers                                                                | ⚠️     | The per-segment `console.log`s exist but **only inside the dead `drawOnCanvas`**, so they never run. Live logs: colour change (line 588) and Test draw (481). The "Test" button, Save filling `#000000` under a "white background" comment (509–511), and the all-grey presets (614) are all as stated.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 9   | README boilerplate, no demo/GIF/LICENSE; only test is CRA default and fails    | ⚠️➕   | README is CRA boilerplate (commit `aac114c` "Improved upon README" deleted 30 lines and left the boilerplate). No LICENSE. The default test **does not even reach its assertion**: `camera_utils` calls `getUserMedia` (absent in jsdom), then `window.alert` (not implemented), and Jest exits 1. ➕ `npm run build` passes locally, but **`CI=true npm run build` fails** because CRA treats the two ESLint warnings as errors. It would fail on GitHub Actions, Vercel and Netlify (all set `CI=true`).                                                                                                                                                                                                                                                                                      |
| 10  | CRA deprecated; legacy Solutions superseded by `@mediapipe/tasks-vision`       | ✅     | React team deprecated CRA on 2025-02-14 [[react.dev]](https://react.dev/blog/2025/02/14/sunsetting-create-react-app). Google lists Hands as a legacy solution provided "as-is", upgraded to Hand Landmarker [[MediaPipe guide]](https://developers.google.com/edge/mediapipe/solutions/guide). npm: `@mediapipe/hands` latest is still `0.4.1675469240` (Feb 2023); `@mediapipe/tasks-vision` is `1.3.0` (Dec 2026).                                                                                                                                                                                                                                                                                                                                                                            |

**Additional findings (➕)**

- **The stop-drawing "debounce" never debounces.** After a release timeout is scheduled, a returning pinch doesn't cancel it, because the cancel branch only runs when `!isDrawingRef`. So **any one-frame pinch dropout ends the stroke** 30 ms later. 30 ms is also shorter than one camera frame (~33 ms at 30 fps).
- **The start and end of every stroke are dropped.** The spline loop needs 4 buffered points before drawing and starts at `points[1]`. On release, the remaining buffer is discarded. Roughly the first segment and the last 2 segments of every stroke (~100 ms of motion) are never drawn.
- **The model loads from an unpinned CDN path** (`cdn.jsdelivr.net/npm/@mediapipe/hands/<file>`, no version), so the JS and wasm versions can drift.
- **No error states.** A denied camera triggers a `window.alert` from `camera_utils`; nothing handles model-load failure or a missing WebGL context.
- **All work shares the main thread.** Inference runs synchronously inside `camera_utils`' rAF loop, on the same thread as drawing and the UI.
- **The results callback is re-registered** through an effect with a missing dependency (ESLint `react-hooks/exhaustive-deps`), which invites stale closures.
- **Package hygiene.** Testing libraries sit in `dependencies`, `@testing-library/user-event` is v13, and `web-vitals`, `logo.svg` and the manifest are unused CRA leftovers.

Build/test output (Node 24.22.1, npm 11.19.1), run 2026-12-07:

```
npm ci                       → ok (install-script warnings only)
npm run build                → "Compiled with warnings." (2 ESLint warnings), 85.45 kB gzip JS
CI=true npm run build        → "Treating warnings as errors because process.env.CI = true. Failed to compile." exit 1
CI=true npm test             → "Failed to acquire camera feed: Error: getUserMedia is not implemented in this browser"
                               "Error: Not implemented: window.alert" → exit 1
```

### 1.3 How common is this idea? (research)

Searched with the GitHub search API via `gh` (2026-12-07):

| Query                  | Repos     |
| ---------------------- | --------- |
| `air canvas`           | **3,297** |
| `air canvas mediapipe` | 718       |
| `hand gesture drawing` | 1,542     |
| `gesture whiteboard`   | 280       |
| `virtual painter hand` | 276       |

- **It's a canonical beginner tutorial.** GeeksforGeeks ("Create Air Canvas using Python-OpenCV"), C# Corner ("How to Build Air Canvas?"), several Medium/DEV walkthroughs, a Substack "daily Python project", and an IRJET paper all teach the same loop: fingertip → line on a canvas [[GfG]](https://www.geeksforgeeks.org/create-air-canvas-using-python-opencv/) [[C# Corner]](https://c-sharpcorner.com/article/how-to-build-air-canvas) [[DEV]](https://dev.to/vishaaxl/beginner-python-project-build-an-augmented-reality-drawing-app-using-opencv-and-mediapipe-19kl) [[Medium]](https://medium.com/@pankajyadav_7739/create-interactive-digital-art-drawing-with-hand-gestures-using-python-and-opencv-25c047ce7468).
- **Attention is low even for the best.** The most-starred "air canvas" repo, [infoaryan/Air-Canvas-project](https://github.com/infoaryan/Air-Canvas-project), has 128★ and was last pushed in 2020. Most results are Python/OpenCV scripts with keyboard controls.
- **Nobody tests or measures.** I opened the file trees of 8 of the most visible repos, all with **no tests and no CI**: [arefmalek/airdraw](https://github.com/arefmalek/airdraw), [Cygra/hand-gesture-whiteboard](https://github.com/Cygra/hand-gesture-whiteboard), [janiespalem/vboard](https://github.com/janiespalem/vboard), [janus-tiu/air-canvas](https://github.com/janus-tiu/air-canvas), infoaryan/Air-Canvas-project, MadhumithaKolkar/AirFlow, kanishkasah20/Air_Canvas_ml_model, Abhay-Chirania/hand-write. None publishes latency or false-trigger numbers.

**What a typical tutorial-style version looks like:** a Python script (or a single React component) with index-tip-as-pen, raw landmarks, pixel thresholds, a keyboard or "finger-count" colour switch, no undo, and a README that lists `pip install` and a screenshot. Your current repo matches this almost exactly, which is the problem.

**What separates the few good ones:**

| Project                                                                                | What it does right                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [arefmalek/airdraw](https://github.com/arefmalek/airdraw) (224★, most-starred I found) | One GIF per gesture at the top of the README, a **blog post explaining the approach**, a distinct gesture (translate shapes).                                                                                                |
| [Cygra/hand-gesture-whiteboard](https://github.com/Cygra/hand-gesture-whiteboard)      | **Live demo on GitHub Pages**, a distinctive twist (3D balloon strokes with physics), a gesture table, a privacy statement ("processing runs in the browser").                                                               |
| [janiespalem/vboard](https://github.com/janiespalem/vboard)                            | **Palm-size-normalised** gesture thresholds and an "implementation notes" section that explains engineering choices.                                                                                                         |
| Ultraleap TouchFree (commercial touchless UI)                                          | Explicit interaction design against accidental activation: Hover & Hold with visible countdown, Air Push, clear affordances [[Ultraleap docs]](https://docs.ultraleap.com/TouchFree/touchless-interfaces/interactions.html). |

In short: the good ones have an **instant demo**, a **clear differentiator**, and **written reasoning**. Nobody pairs that with **tests and measured results**. That combination is the opening.

Relevant technique sources:

- 1€ filter: Casiez, Roussel, Vogel, CHI 2012, DOI 10.1145/2207676.2208639 [[paper]](https://hal.archives-ouvertes.fr/hal-00670496) [[authors' page]](https://cristal.univ-lille.fr/~casiez/1euro).
- MediaPipe Hand Landmarker (tasks-vision) web guide; it suggests web workers to avoid blocking [[guide]](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker/web_js).
- Hand-tracking model card (Oct 2021) with a fairness section that evaluates error across six skin-tone types [[model card PDF]](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Hand%20Tracking%20(Lite_Full)%20with%20Fairness%20Oct%202021.pdf). _Caveat:_ I confirmed the PDF exists. The figures I saw (lite-model MNAE ≈ 5.7% ± 0.9% across skin tones, "no error pattern") come from a secondary source quoting it, not from my own reading.
- A study comparing mid-air selection techniques (Push, Tap, Dwell, Pinch), ISS 2022, hosted on York University's HCI pages [[paper]](https://www.yorku.ca/mack/iss2022.html).

### 1.4 Distance from "pin-worthy"

Far, but not hopeless. The **idea** is fine; the **execution** is a prototype. To be pinned, a visitor needs to see four things within a minute:

1. A GIF or live demo that works without installing anything, ideally without a webcam.
2. Proof of engineering beyond a tutorial.
3. A README that explains decisions.
4. Green CI.

The current repo has none of the four. Getting there is essentially a rewrite. Very little code carries over, but the concept, the gesture vocabulary (pinch = pen) and the layered-canvas idea do.

---

## Phase 2: Scope decision

### 2.1 Directions

|       | Direction                                       | One-line description                                                                                                                                                                                                                        |
| ----- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A** | Polish in place                                 | Keep CRA and legacy MediaPipe. Fix the bugs, delete dead code, add a README, GIF, LICENSE and a test.                                                                                                                                       |
| **B** | Same scope, rebuilt properly                    | Vite + TS + tasks-vision, vector strokes, undo, export, deploy. A "nicer air canvas".                                                                                                                                                       |
| **C** | Whiteboard on an engineered gesture-input layer | B plus a tested input pipeline as the centrepiece: 1€ filter, hysteresis/debounce state machine, scale-invariant pinch, calibrated mapping, worker inference, fixture replay tests, measured latency and false-trigger rate, hands-free UI. |
| **D** | Use-case pivot: presenter annotation            | Annotate over slides/PDF/screen-share hands-free, with a laser pointer and next-slide gestures.                                                                                                                                             |
| **E** | Abandon; build something else                   | Pick a different portfolio project.                                                                                                                                                                                                         |

### 2.2 Scores (1–5, higher is better)

| Criterion (weight)                       | A     | B   | C      | D     | E   |
| ---------------------------------------- | ----- | --- | ------ | ----- | --- |
| First impression in 30 s (×2)            | 2     | 3   | 4      | 4     | ?   |
| Technical depth you can explain (×2)     | 1     | 2   | **5**  | 3     | ?   |
| Reads as your own work, not a clone (×2) | 1     | 2   | **4**  | 4     | ?   |
| Real usefulness (×1)                     | 1     | 2   | 3      | **4** | ?   |
| Feasibility in ~48 h (×2)                | **5** | 4   | 4      | 2     | 2   |
| Fit with SWE-internship goal (×1)        | 2     | 3   | **5**  | 3     | ?   |
| **Weighted total (/50)**                 | 21    | 27  | **42** | 33    | n/a |

Notes on the scores:

- **A** is cheap but still looks like the 3,000 others, and CRA plus the legacy API date it at first glance.
- **B** is fine but generic. "I rebuilt the tutorial with nicer code" doesn't give an interviewer anything to dig into.
- **C** gives a story with real engineering:
  - "Raw landmarks jitter. I used a 1€ filter and measured the jitter/lag trade-off."
  - "Pinches flicker. I built a state machine with hysteresis and time debouncing, and I test it against recorded landmark sequences in CI."
  - "Inference blocked the UI, so I moved it to a worker and measured frame-to-ink latency."

  The replay harness is the **same thing** that powers the no-webcam live demo, so visitors without a camera still see it work.

- **D** is the most "useful", but its core still needs everything in C. Overlaying other apps isn't possible from a browser; you'd capture the screen into the page. It doubles the surface area, so it's the likeliest to end half-finished.
- **E**: the brief asks whether this is a dead end. **It isn't.** The idea is crowded _at the tutorial level_, and that's an advantage for C. A well-engineered version stands out precisely because the field is full of weak ones, and you keep the hackathon origin story. Starting over throws that away for an unknown.

### 2.3 Decision: **C, with D's best idea as a cuttable stretch**

Build **a hands-free whiteboard that runs entirely in the browser, on top of a gesture-input pipeline that is filtered, debounced, calibrated, tested against landmark fixtures in CI, and measured.** Keep the input layer framework-free (`src/input/` has no DOM or React imports) so it could later be extracted as a library.

What would make me change this: if real-webcam testing shows tasks-vision is unusable on your laptop (< 15 fps even on CPU), the fallback is B with the fixture-tested pipeline but main-thread inference.

---

## Phase 3: Plan for the chosen direction

### 3.1 Keep / rewrite / delete

| Item                                                                                               | Fate            | Reason                                                                         |
| -------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------ |
| Concept, pinch-to-draw vocabulary                                                                  | **Keep**        | Sound, and widely understood.                                                  |
| Layered canvases (ink / cursor separation)                                                         | **Keep (idea)** | Correct approach; reimplemented with DPR handling and a vector model.          |
| `App.js` logic (mapping, pinch, fist, spline, save)                                                | **Rewrite**     | Every piece has a correctness bug listed above.                                |
| Dead smoothing code, Test button, fist-clear, debug logs                                           | **Delete**      | Dead or harmful.                                                               |
| CRA scaffolding (`react-scripts`, `reportWebVitals`, `setupTests`, logos, manifest, `App.test.js`) | **Delete**      | Deprecated tool; unused files.                                                 |
| `@mediapipe/hands`, `camera_utils`, `drawing_utils`, `react-webcam`                                | **Delete**      | Replaced by `@mediapipe/tasks-vision` + plain `getUserMedia`.                  |
| Dark sidebar CSS                                                                                   | **Delete**      | New layout: the toolbar lives inside the board so the air cursor can reach it. |

**Repo strategy: rewrite in place, same repo, on `overhaul`, merge into `master` when you're happy.** Keeping history shows the evolution from hackathon to engineered project, which is a good story. A new repo would lose it and leave a dead repo behind. Renaming is optional and cheap later (GitHub redirects the old URL); see Decisions.

### 3.2 Architecture

```mermaid
flowchart LR
  subgraph Sources["Hand sources (same interface)"]
    CAM["Camera + HandLandmarker<br/>(Web Worker, main-thread fallback)"]
    REP["Replay<br/>(recorded / synthetic JSON)"]
  end
  CAM --> F
  REP --> F
  subgraph Pipeline["src/input (pure TS, unit-tested)"]
    F["HandFrame<br/>21 landmarks + world landmarks"] --> G["Geometry<br/>pinch ratio, pointer point"]
    G --> M["Mapping<br/>camera ROI → board"]
    M --> O["1€ filter"]
    O --> S["Gesture state machine<br/>hysteresis + debounce + loss grace"]
  end
  S -->|"down / move / up / hover"| C["Board controller"]
  MOUSE["Mouse / pen / touch"] --> C
  C -->|"air click"| UI["Air-clickable toolbar"]
  C --> D["Document model<br/>strokes + undo/redo"]
  D --> R["Canvas renderer<br/>(committed cache + live layer + cursor)"]
```

**Stack, with justification**

| Choice               | Pick                                                                                                     | Why (and what I rejected)                                                                                                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build tool           | **Vite 8**                                                                                               | The React team points CRA users to Vite-class tools. It's fast, standard and boring. Next.js would add SSR and routing this app doesn't need.                                                         |
| Language             | **TypeScript 6.0 (strict)**                                                                              | Landmark arrays and state machines are exactly where types catch bugs. TS 7 skipped for tooling compatibility (A5).                                                                                   |
| UI                   | **React 19**                                                                                             | You already know it, and it's what front-end roles want. Used only for chrome (toolbar, dialogs, status). Hot paths (pipeline, rendering) stay outside React state so 30 fps updates don't re-render. |
| Vision runtime       | **`@mediapipe/tasks-vision` HandLandmarker** (VIDEO mode, GPU delegate with CPU fallback, `numHands: 1`) | The official successor to legacy Hands, with world landmarks in metres and an ES-module wasm build (good for workers). Rejected TF.js handpose: older, slower, less maintained.                       |
| Where inference runs | **Web Worker** (ImageBitmap transferred each frame), **main-thread fallback**                            | Inference is the longest per-frame task; off-thread keeps drawing and the UI smooth. Fallback because worker + WebGL in OffscreenCanvas isn't universal.                                              |
| Rendering            | **Canvas 2D**, 3 layers: committed-ink cache, live stroke, cursor/overlay                                | Thousands of polyline points render trivially fast in 2D. WebGL/Pixi would be complexity without need. SVG DOM would be slow for live input.                                                          |
| State                | **Tiny hand-written store** with snapshot undo/redo, exposed via `useSyncExternalStore`                  | Undo on an immutable array of strokes is ~60 lines. Redux/Zustand aren't needed and hide the interesting part.                                                                                        |
| Tests                | **Vitest** (unit + fixture replay), **Playwright** (e2e smoke, Edge/Chromium)                            | Vitest is Vite-native. Playwright can drive the real app headless.                                                                                                                                    |
| Lint/format          | ESLint 9 flat config + typescript-eslint + react-hooks; Prettier                                         | Standard.                                                                                                                                                                                             |
| CI/CD                | GitHub Actions: lint, typecheck, test, build, e2e; deploy `dist/` to GitHub Pages                        | Free, and it gives the README a green badge and a live link.                                                                                                                                          |

**Directory layout**

```
src/
  input/      geometry, oneEuro, mapping, gestureMachine, pipeline, types   ← no DOM, no React
  vision/     camera, handLandmarker (worker + main), replay source, recorder
  board/      document + history, controller, eraser geometry, renderer, export
  ui/         App, Toolbar, StatusBar, CameraPreview, dialogs, air-target hit testing
  fixtures/   synthetic hand generator + scenario builders (used by tests, bench and demo)
tests/        e2e (Playwright)
scripts/      bench + fixture generation
docs/         ARCHITECTURE.md, TESTING.md, PERFORMANCE.md
```

### 3.3 Core hard problems

**(1) Jitter vs latency.** Raw MediaPipe landmarks jitter by a few pixels at rest, and any smoothing adds lag.

- _Solution:_ a **1€ filter** on the pointer in board units. It applies a low cutoff when the hand is still (kills jitter) and raises the cutoff with speed (kills lag).
- _Tuning:_ the paper's procedure. Set β = 0 and raise `minCutoff` until jitter at rest is acceptable, then raise β until fast-motion lag is acceptable.
- _Stroke shape:_ render with midpoint quadratic curves, which smooth the line's shape without moving its points.
- _Measure:_ on synthetic sequences with known ground truth, report at-rest jitter (px std-dev) and lag (ms, via cross-correlation) for raw vs filtered (`npm run bench`). On real recordings, at-rest jitter only.

**(2) Gesture false positives (the "Midas touch" problem).**

- _Scale-invariant pinch:_ `ratio = |thumbTip − indexTip| / palmSize`, computed on **3D world landmarks** (metres, invariant to camera distance and in-plane rotation). `palmSize` is the mean of the rigid palm triangle (wrist, index MCP, pinky MCP), so it doesn't depend on finger pose.
- _Hysteresis:_ enter the pinch below `0.30`, leave above `0.45` (A6: tune on real data).
- _Time debounce:_ the pinch must hold ≥ 2 frames / 40 ms to start a stroke; it must be released ≥ 80 ms to end one. This bridges one- or two-frame dropouts.
- _Tracking loss:_ a 200 ms grace window, after which the stroke ends cleanly; it never "jumps" to a new location.
- _No destructive gestures:_ Clear is a toolbar action and is undoable.
- _Stroke-tail trimming:_ removes the hook drawn while the fingers open.
- _Measure:_ false strokes per minute on hover-only fixtures (target **0**), strokes per intended stroke on dropout fixtures (target **1.0**).

**(3) Camera space → screen space.**

- Mirror x (selfie view).
- Map a **region of interest** (default: the central 70% of frame width, with height chosen so the ROI has the board's 16:9 aspect) to the full board. This gives uniform scaling with no stretch, and the edges are reachable without the hand leaving the frame.
- _Pointer point:_ the **midpoint of thumb tip and index tip**. It stays near the pinch contact point, so the cursor moves less at pinch onset than the index tip alone.
- _Optional reach calibration:_ 3 s sweeping the hand, then fit the ROI to the swept bounding box. Saved in localStorage.

**(4) Robustness.**

| Risk                | Approach                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Left hand           | Geometry is symmetric. Tests run every scenario mirrored.                                                                |
| Skin tone           | Can't fix the model. Cite the model card's per-skin-tone evaluation and invite real recordings across users (Decisions). |
| Lighting            | Show a "hand not found" state quickly and a "too dark" hint from a cheap luminance check.                                |
| Glasses             | Not relevant (hand model, not face).                                                                                     |
| Hand size, distance | Ratio-based thresholds. Tests cover 0.6×–1.6× scale.                                                                     |
| Rotation            | World-landmark distances are rotation-invariant. Tests cover ±40° roll.                                                  |
| Multiple hands      | `numHands: 1`.                                                                                                           |

**(5) Performance on a mid-range laptop.**

| Metric                               | Target                                   | How measured                                                                                                              |
| ------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Tracking rate                        | ≥ 30 fps (≥ 24 acceptable)               | In-app perf HUD (frames with results / s)                                                                                 |
| Inference time                       | p50 ≤ 15 ms, p95 ≤ 25 ms (GPU delegate)  | HUD, `performance.now()` around `detectForVideo`                                                                          |
| Frame → ink latency (software)       | p50 ≤ 50 ms, p95 ≤ 80 ms                 | HUD: from `requestVideoFrameCallback` frame time to the ink-paint rAF                                                     |
| Motion → photon (end to end)         | ≤ 120 ms median                          | Film hand + screen with a 240 fps phone camera, count frames between finger and ink (documented in `docs/PERFORMANCE.md`) |
| Pipeline compute                     | < 0.2 ms/frame                           | `npm run bench` (Node)                                                                                                    |
| Main-thread long tasks while drawing | none > 50 ms                             | Chrome Performance panel / `PerformanceObserver('longtask')` in HUD                                                       |
| False strokes while hovering         | 0 on fixtures; < 1 per 5 min in real use | Fixture tests in CI; manual 5-minute hover test                                                                           |

### 3.4 Testing strategy (works without a webcam)

1. **Unit tests (Vitest):** 1€ filter (convergence, lag behaviour, timestamp handling), geometry (pinch ratio invariance to scale, rotation and handedness), mapping (mirroring, ROI, aspect, clamping), state machine (every transition, hysteresis, debounce, grace), document/history (undo/redo/limits), eraser hit-testing, export.
2. **Fixture replay tests:** a **synthetic hand generator** builds 21 image and world landmarks from parameters (position, scale, roll, pinch amount, handedness) plus Gaussian noise and dropouts. Scenario builders (hover with jitter, borderline pinch, draw a square, dropout mid-stroke, tracking loss, toolbar air-click, left hand, far/near) run through the _real_ pipeline in Node, with assertions on the produced strokes and events. Metrics (false strokes, strokes per intended stroke, endpoint error) are asserted against the targets.
3. **Recorded fixtures:** the in-app recorder (`?record`) saves real landmark sessions as JSON. Drop them in `src/fixtures/recorded/` and the same assertions run on real data. **This is the most important thing for you to do with a webcam** (Decisions).
4. **Component test (Vitest + jsdom):** the app renders, mouse mode draws, undo works.
5. **E2E (Playwright):** load the built app, draw with the mouse and check that ink exists and undo/redo work, run the replay demo and check strokes appear, air-click a toolbar button via a replay fixture, and check the camera-denied error state with mocked `getUserMedia`.
6. **CI (GitHub Actions):** `npm ci → lint → typecheck → test → build → e2e`, plus a separate Pages deploy workflow on `master`.

### 3.5 Milestones

Each milestone ends with build + tests green and a commit. ✂️ = cut first if time runs short.

| #      | Milestone                                                                                                                                                                                                                                | Done when                                                                                                                               |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **M0** | **Scaffold**: remove CRA; Vite + React + TS strict; ESLint/Prettier; Vitest; MIT LICENSE; CI workflow                                                                                                                                    | `npm run lint`, `typecheck`, `test`, `build` all pass; old code gone                                                                    |
| **M1** | **Demoable vertical slice**: camera → HandLandmarker (main thread) → pinch → ink on a fixed-aspect vector board; mouse drawing; **replay demo** from a synthetic session                                                                 | You can draw with mouse or pinch; `?demo` draws by itself with no webcam; unit tests for geometry, mapping and 1€                       |
| **M2** | **Gesture engine**: state machine (hysteresis, debounce, loss grace, tail trim), pipeline, synthetic generator + scenario suite                                                                                                          | All scenario tests pass: 0 false strokes while hovering, 1 stroke per dropout-mid-stroke, invariance tests (scale, rotation, left hand) |
| **M3** | **Document model**: undo/redo, stroke eraser, undoable clear, resize-safe rendering, PNG (correct background) + SVG export, keyboard shortcuts                                                                                           | Unit tests for history, eraser and export; resizing never loses ink                                                                     |
| **M4** | **Hands-free UI**: air-clickable in-board toolbar (colours, size, pen/eraser, undo, redo, clear, save) with hover and press feedback; status pill; camera PiP with landmarks + ROI box; onboarding (camera / demo / mouse); error states | Whole app usable with no mouse; replay test proves an air click; camera-denied state renders                                            |
| **M5** | **Performance**: perf HUD (fps, inference p50/p95, frame→ink latency, long tasks); ✂️ worker inference with fallback; `npm run bench`                                                                                                    | HUD shows live numbers; bench prints the jitter/lag table; worker path works or is documented as blocked                                |
| **M6** | ✂️ **Calibration & settings**: reach calibration; sensitivity and smoothing settings; persisted                                                                                                                                          | Calibrated ROI is used for mapping; settings survive reload                                                                             |
| **M7** | **E2E + deploy**: Playwright suite; CI runs it; GitHub Pages workflow                                                                                                                                                                    | `npm run e2e` passes locally; workflows valid                                                                                           |
| **M8** | **Presentation**: README (pitch, demo, how it works + diagram, design decisions, measured results), `docs/`, recorder docs, repo metadata                                                                                                | README reads well in under a minute; everything claimed is verified or marked as to-be-measured                                         |
| S1     | ✂️✂️ Shape snapping (hold to straighten a line, rect or ellipse)                                                                                                                                                                         | n/a: stretch                                                                                                                            |
| S2     | ✂️✂️ Presenter mode (annotate over an image/PDF background)                                                                                                                                                                              | n/a: stretch                                                                                                                            |

Time estimate for you (if building from scratch at your pace): M0 3 h · M1 8 h · M2 8 h · M3 6 h · M4 8 h · M5 5 h · M6 3 h · M7 3 h · M8 4 h ≈ **48 h**.

### 3.6 How it presents on your profile

- **Repo name:** keep `hand-gesture-whiteboard` (A3), or rename (see Decisions).
- **Description:** _"Hands-free whiteboard for the browser: pinch to draw, with a tested gesture pipeline (1€ filter, hysteresis state machine). Runs fully on-device."_
- **Topics:** `hand-tracking`, `mediapipe`, `gesture-recognition`, `computer-vision`, `typescript`, `react`, `vite`, `canvas`, `one-euro-filter`, `whiteboard`.
- **README structure:**
  1. Title, one-line pitch, badges (CI, licence), **Live demo** link, and "no webcam? watch the demo".
  2. Demo GIF (you record it; instructions in README).
  3. Features and the gesture table.
  4. How it works: a mermaid diagram and 5 short paragraphs (pinch ratio, 1€, state machine, mapping, worker).
  5. Design decisions & trade-offs.
  6. Measured results (bench table; real-camera numbers to fill in).
  7. Testing (how fixtures work).
  8. Run locally, then privacy, limitations, licence.
- **Deployment:** GitHub Pages via Actions (relative base path, so it works under any repo name). Enable it in Settings → Pages → Source: GitHub Actions.
- **First-minute checks a visitor makes:** green CI badge ✔ · LICENSE ✔ · recent commits with clear messages ✔ · `src/` that isn't one giant file ✔ · tests folder ✔ · a live link that works without a webcam ✔ · no leftover boilerplate ✔.

### 3.7 Risks and open questions

| Risk                                                                      | Likelihood | Mitigation                                                                                        |
| ------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------- |
| Thresholds tuned on synthetic data feel wrong on a real hand              | **High**   | Recorder + settings sliders. Defaults are conservative. Re-tuning is your first task (Decisions). |
| tasks-vision in a worker fails (WebGL in OffscreenCanvas, module loading) | Medium     | Main-thread fallback is the default path; the worker is opt-in until verified on real hardware.   |
| GPU delegate unavailable (old GPU, Linux, headless)                       | Medium     | Automatic CPU fallback; HUD shows which delegate is active.                                       |
| Safari/iOS quirks (WebGL2, OffscreenCanvas, camera)                       | Medium     | Target Chromium and Firefox desktop; document Safari as best-effort.                              |
| Synthetic demo looks "fake"                                               | Medium     | Label it; replace with a real recording (one command).                                            |
| External model URL changes                                                | Low        | Versioned URL (`/float16/1/`); option to self-host the `.task` in `public/`.                      |
| Time                                                                      | Medium     | The cut list above; M0–M4 + M7–M8 already make a pinnable project.                                |

### 3.8 Where the build differs from this plan

The plan above is left as it was written. These are the places where the code ended up different, and why:

| Plan said                                         | Built                                                                                          | Why                                                                                                                       |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1€ defaults from the paper's procedure            | `minCutoff 0.5, beta 0.01` (A11)                                                               | The benchmark showed the first guess (1.2 / 0.004) had more jitter **and** more lag.                                      |
| Inference in a Web Worker, main-thread fallback   | Main thread by default; worker opt-in (A12)                                                    | The worker works in Chromium, but whether it helps can only be judged with a real camera.                                 |
| Press debounce "≥ 2 frames / 40 ms"               | 30 ms                                                                                          | At 30 fps the second pinched frame arrives after 33 ms, so 30 ms confirms on exactly 2 frames. 40 ms would have needed 3. |
| Reach calibration "3 s"                           | 5 s, at least 45 samples                                                                       | Time to reach all four edges, and enough samples to trim the outer 3% on each axis.                                       |
| Three canvas layers (ink, live, cursor)           | Two (ink, and live + cursor)                                                                   | The cursor changes whenever the live stroke does, so a separate layer saved nothing.                                      |
| ESLint 9                                          | ESLint 10                                                                                      | Current at build time, and compatible with typescript-eslint 8.74.                                                        |
| Playwright on "Edge/Chromium"                     | Chromium only                                                                                  | Edge is Chromium. One project keeps CI simple. Firefox and Safari are untested (see README › Limitations).                |
| `ui/CameraPreview`                                | `app/preview.ts` (a drawing function) plus a `<canvas>` in `App`                               | It's drawn from the engine's frame handler, outside React, like the board.                                                |
| Hover and press feedback on air-clickable buttons | Done, plus an undoable-Clear toast, "no hand" / "too dark" hints and a session recorder/replay | Found necessary while building M4–M6.                                                                                     |
| S1 shape snapping, S2 presenter mode              | Not built                                                                                      | Stretch goals. Time went to tests, measurement and docs instead.                                                          |

---

## Decisions for me

1. **Fill in your profile** (skills, hours, target roles). If you're aiming at CV/ML roles rather than SWE, the plan would shift weight toward model work (e.g. training a custom gesture classifier on recorded landmarks).
2. **Record real landmark sessions** with the built-in recorder (open the app with `?record`, about 5 short clips: hover, draw, write a word, left hand, poor lighting). Commit them under `src/fixtures/recorded/`, then re-tune the pinch thresholds in `src/input/config.ts` until the recorded-fixture tests pass with zero false strokes.
3. **Replace the synthetic demo** with one of those real recordings. Labelled honestly, it's far more convincing.
4. **Record the README GIF** (about 8 s, drawing + undo + toolbar air-click). I can't do this without a camera.
5. **Licence:** MIT assumed. Change it if you prefer Apache-2.0 (matches MediaPipe).
6. **Rename?** Keep `hand-gesture-whiteboard`, or pick something memorable (check it isn't taken). GitHub redirects old URLs.
7. **Enable GitHub Pages** (Settings → Pages → Source: GitHub Actions) after merging, and add the live URL to the repo's About box.
8. **Merge strategy:** I suggest a normal merge of `overhaul` into `master` (keeps the step-by-step history). Consider tagging the old state first: `git tag hackathon-v0 aac114c`.
9. **Run it on real hardware** and fill in the "to be measured" rows in `docs/PERFORMANCE.md` (fps, inference, latency on your laptop).
