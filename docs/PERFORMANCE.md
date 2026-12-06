# Performance

What is measured, how, and what is still to be measured on real hardware. Every number here
was produced by a command you can re-run; anything not yet measured says so.

## Targets (from PLAN.md)

| Metric                               | Target                                   | Status                                                                    |
| ------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------- |
| Tracking rate                        | ≥ 30 fps (≥ 24 acceptable)               | **To be measured** with a real webcam (HUD)                               |
| Inference time                       | p50 ≤ 15 ms, p95 ≤ 25 ms (GPU delegate)  | ✅ 6–7 ms median on a still frame (see below); real camera to be measured |
| Frame → ink latency (software)       | p50 ≤ 50 ms, p95 ≤ 80 ms                 | **To be measured** (HUD)                                                  |
| Motion → photon (end to end)         | ≤ 120 ms median                          | **To be measured** (phone slow-motion video, method below)                |
| Pipeline compute                     | < 0.2 ms/frame                           | ✅ ~0.3 µs p50, 1.4 µs p99 (`npm run bench`)                              |
| Main-thread long tasks while drawing | none > 50 ms                             | **To be measured** (HUD counts them)                                      |
| False strokes while hovering         | 0 on fixtures; < 1 per 5 min in real use | ✅ 0 on fixtures (CI); real use to be measured                            |

## 1. Synthetic benchmark (`npm run bench`)

The benchmark replays synthetic hand sequences with known ground truth through the real
pipeline (`src/fixtures/`), so it can compare designs fairly: same frames in, different
pipeline out. It cannot tell you how noisy MediaPipe is on your camera; for that, record a
session (see [TESTING.md](TESTING.md)).

Board units: the board is 1920×1080 units (1 unit = 1 px on a 1920-wide board). Synthetic noise
is Gaussian on camera landmarks (default σ = 1.2 px at 640×480), which the camera→board
mapping magnifies about 4.3×.

2026-12-06 · Node v24.22.1 · AMD Ryzen 7 7840HS w/ Radeon 780M Graphics · synthetic fixtures (30 fps)

### Jitter with the hand held still

_RMS distance from the mean position, board units, after a 0.5 s warm-up._

| Camera noise (σ) | Raw jitter (units RMS) | 1€ jitter | Reduction |
| ---------------- | ---------------------- | --------- | --------- |
| 0.6 px           | 2.7                    | 0.7       | 3.8×      |
| 1.2 px (default) | 5.3                    | 1.6       | 3.3×      |
| 2.5 px           | 11.0                   | 4.0       | 2.7×      |

### Lag and error while moving

_Hand tracing a 250-unit circle. Lag = time shift that best aligns the pointer with the true path (cross-correlation)._

| Hand speed   | Raw lag | 1€ lag | Raw mean error | 1€ mean error |
| ------------ | ------- | ------ | -------------- | ------------- |
| 300 units/s  | 0 ms    | 27 ms  | 4.6            | 8.4           |
| 700 units/s  | 0 ms    | 16 ms  | 4.6            | 11.9          |
| 1500 units/s | 0 ms    | 11 ms  | 4.6            | 17.5          |

### 1€ filter tuning (★ = default)

_The jitter/lag trade-off. Lower minCutoff = steadier but laggier; higher beta = less lag when moving fast._

| minCutoff | beta   | Jitter at rest | Lag @700/s | Mean error @700/s |
| --------- | ------ | -------------- | ---------- | ----------------- |
| 0.5       | 0      | 1.3            | 251 ms     | 162.8             |
| 0.5       | 0.004  | 1.4            | 30 ms      | 21.4              |
| 0.5 ★     | 0.01 ★ | 1.6            | 16 ms      | 11.9              |
| 0.5       | 0.02   | 1.9            | 10 ms      | 7.6               |
| 1.2       | 0      | 1.7            | 124 ms     | 85.6              |
| 1.2       | 0.004  | 1.8            | 28 ms      | 19.6              |
| 1.2       | 0.01   | 1.9            | 16 ms      | 11.3              |
| 1.2       | 0.02   | 2.2            | 10 ms      | 7.5               |
| 3         | 0      | 2.5            | 53 ms      | 36.8              |
| 3         | 0.004  | 2.5            | 22 ms      | 15.9              |
| 3         | 0.01   | 2.6            | 14 ms      | 10.1              |
| 3         | 0.02   | 2.7            | 9 ms       | 7.1               |

### False strokes while hovering

_Naive = one threshold (0.375) on the same pinch ratio, no hysteresis, no debounce._

| 5 × 1 min of hovering, no pinch intended | This pipeline (strokes/min) | Naive threshold (strokes/min) |
| ---------------------------------------- | --------------------------- | ----------------------------- |
| Relaxed open hand (ratio 0.80)           | 0.0                         | 0.0                           |
| Half-closed hand (ratio 0.50)            | 0.0                         | 0.4                           |
| Borderline (ratio 0.42)                  | 0.0                         | 158.2                         |
| Borderline (ratio 0.40)                  | 0.0                         | 309.8                         |

### Strokes broken by tracking glitches

_1.00 = every intended stroke drawn as exactly one stroke._

| Glitch mid-stroke (20 seeds)    | This pipeline (strokes per intended) | Naive |
| ------------------------------- | ------------------------------------ | ----- |
| 1 frame misread as open         | 1.00                                 | 2.00  |
| 2 frames misread as open        | 1.00                                 | 2.00  |
| Hand lost for 3 frames (100 ms) | 1.00                                 | 2.00  |
| Hand lost for 5 frames (167 ms) | 1.00                                 | 2.00  |

### Compute cost

_Node, single thread, over the 13-stroke demo session._

| Per frame                                                 | p50    | p95    | p99    |
| --------------------------------------------------------- | ------ | ------ | ------ |
| Pipeline (geometry + mapping + 1€ + state machine)        | 0.3 µs | 0.7 µs | 1.4 µs |
| Pipeline + air controller + board store (mean of 20 runs) | 0.4 µs | 0.7 µs | —      |

### How the 1€ defaults were chosen

The first guess was `minCutoff 1.2, beta 0.004`. The sweep above showed it was dominated:
`minCutoff 0.5, beta 0.01` has **less jitter at rest (1.6 vs 1.8 units) and less lag (16 vs 28
ms at 700 units/s)**. A wider check (3 seeds; speeds 60–1500 units/s; noise 1.2 and 2.5 px) gave
the same picture at every speed: lag 69→28→16→11 ms vs 81→43→27→20 ms, with jitter level at
2.5 px noise. That's the 1€ paper's tuning procedure, run on synthetic data. Re-run it on real
recordings before trusting it: MediaPipe's noise is not white.

### Reading the gesture tables

- **False strokes:** a hand resting in the hysteresis band (pinch ratio 0.40–0.42) makes a
  single-threshold detector fire 150–300 times a minute. The state machine draws nothing.
- **Glitches:** one or two misread frames, or a hand lost for up to 5 frames, split every stroke
  in two for the naive detector. The press/release debounce and the 200 ms loss grace keep it
  as one.

## 2. In-browser measurements

Measured in Microsoft Edge (Chromium) on the development machine: AMD Ryzen 7 7840HS with
Radeon 780M integrated graphics. That is a fast laptop, so these numbers are a best case,
not the "mid-range laptop" target.

| What                           | Main thread               | Web Worker (`?worker`)                                      |
| ------------------------------ | ------------------------- | ----------------------------------------------------------- |
| Delegate                       | GPU                       | GPU (OffscreenCanvas)                                       |
| Model + runtime load           | 766 ms                    | 581 ms (dev), 872 ms camera start incl. worker (prod build) |
| Inference, 640×480 still frame | median 6.4 ms, p95 7.3 ms | median 7.3 ms (20 frames; first frame 285 ms warm-up)       |

These were measured on still frames with no hand, because no webcam was available. With a hand
in view MediaPipe switches from palm detection to landmark tracking, so the cost per frame
changes; the HUD shows the real numbers.

### Worker inference

`?worker` runs MediaPipe in a module Web Worker. Frames go over as transferred `ImageBitmap`s
(zero-copy), and a frame is **dropped** rather than queued while the previous one is still in
flight, so latency stays bounded. If the worker can't start (no `OffscreenCanvas`, no WebGL in
workers, a load error or a 30 s timeout), the app falls back to the main thread and logs a
warning. The HUD's "Inference on" row shows which path is active.

It is **opt-in** for now: it works in Chromium (verified above), but its benefit (a free main
thread while drawing) can only be judged with a real camera. If HUD long tasks are 0 on the main
thread path at 30 fps, the worker adds a frame of latency for no gain.

### Headless Chromium (the e2e suite)

`tests/camera.spec.ts` runs the whole camera path with Chromium's fake camera device and
records what it measured as test annotations. Headless Chromium has no GPU and renders WebGL
in software, so these numbers are **not** a performance result. They are here because they
explain why the e2e thresholds are loose, and because they caught a measurement bug.

| Headless, fake camera (software WebGL) | Main thread | Worker  |
| -------------------------------------- | ----------- | ------- |
| Tracking rate                          | ~5 fps      | ~5 fps  |
| Inference p50                          | ~155 ms     | ~155 ms |
| Frame→ink p50                          | ~168 ms     | ~178 ms |

**The latency bug.** The first version of this test showed frame→ink latency of 5 ms next to
159 ms of main-thread inference, which is impossible: on the main thread, inference runs before
the frame can be drawn. The HUD measured paint time with the `requestAnimationFrame` timestamp,
which is the **start** of the rendering frame. The video-frame callback that runs inference
belongs to the same rendering frame and starts after that timestamp, so the inference time
vanished from the measurement. Paint time is now `performance.now()` inside the paint callback,
and the e2e test asserts that frame→ink latency is at least 90% of inference time on the main
thread, so this can't silently regress. Every frame→ink number measured before that fix was
wrong. None had been published.

## 3. Live HUD (`H` key or `?hud`)

| Row               | Meaning                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| Tracking          | Hand frames processed in the last second.                                                               |
| Inference p50/p95 | Time inside `detectForVideo` (last 120 frames).                                                         |
| Frame→ink p50/p95 | From the camera frame's capture time (`requestVideoFrameCallback` metadata) to the paint that shows it. |
| Pipeline p95      | Geometry + filter + state machine + air controller, per frame.                                          |
| Long tasks (5 s)  | Main-thread tasks > 50 ms in the last 5 s (`PerformanceObserver('longtask')`; Chromium only).           |
| Inference on      | Delegate (GPU/CPU) and thread (main/worker).                                                            |

## 4. Measuring motion → photon (needs a phone)

Software latency misses the camera's exposure and transfer time and the display's scan-out.
To measure the whole chain:

1. Put the phone where it can see both your hand and the screen. Record at 240 fps (most
   phones call it "slow motion").
2. Draw fast horizontal strokes, starting from still, 10 times.
3. In a frame-by-frame player, count frames from the finger starting to move to the ink
   starting to move. Latency = frames ÷ 240 × 1000 ms. Report the median of 10.

## To fill in on your hardware

| Metric                        | Main thread | Worker |
| ----------------------------- | ----------- | ------ |
| Tracking fps (hand in view)   |             |        |
| Inference p50 / p95           |             |        |
| Frame→ink p50 / p95           |             |        |
| Long tasks while drawing 30 s |             |        |
| Motion→photon median          |             |        |
