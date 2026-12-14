# Recorded hand sessions

Real landmark recordings go here. Every `*.json` file in this folder is replayed through the
input pipeline by `npm test` (`src/fixtures/recorded.test.ts`) and reported by
`npm run fixtures`.

## Recording one

1. `npm run dev`, open the app, start the camera.
2. Open **Settings** (or load the page with `?record`) and press **Record hand session**.
3. Do one thing per clip (10–30 s): hover without pinching, draw three strokes, write a word,
   press toolbar buttons, use your left hand, try dim light.
4. Press **Stop and save**. A `hand-session-<date>.json` file downloads. It contains landmark
   coordinates only, no video.

## Making it a test

Give the file a descriptive name (`hover-30s-right.json`, `three-strokes-left.json`) and add an
`expect` block at the top level:

```json
{ "format": "hand-session", "version": 1, "expect": { "strokes": 3 }, ... }
```

A hover-only clip gets `"strokes": 0`. Then:

```sh
npm run fixtures                          # what each clip produces with the current settings
npm run fixtures -- --enter 0.32 --exit 0.47   # try other thresholds
npm test                                  # enforces every expect block
```

When you change thresholds in `src/input/config.ts`, every recorded clip must still pass.
