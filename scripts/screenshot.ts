/**
 * `npm run screenshot [-- <url>]`: captures docs/screenshot.png from a running app (default:
 * the dev server) near the end of the synthetic demo, with the camera preview and perf HUD
 * visible. Start `npm run dev` first.
 */
import { chromium } from '@playwright/test';
import { join } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:5173/';
const out = join(import.meta.dirname, '..', 'docs', 'screenshot.png');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 760 },
    deviceScaleFactor: 1.5,
  });
  await page.goto(new URL('?demo&hud', base).href);
  // Wait until the demo is writing its last word ("hi"), while the preview is still live.
  await page.waitForFunction(() => (window.__whiteboard?.strokeCount() ?? 0) >= 12, undefined, {
    timeout: 60_000,
    polling: 100,
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: out });
  console.log(`Saved ${out}`);
} finally {
  await browser.close();
}
