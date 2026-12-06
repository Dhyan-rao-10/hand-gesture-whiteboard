import { expect, ready, status, test } from './helpers';

test('a denied camera explains what happened and offers a way out', async ({
  page,
  consoleErrors,
}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await page.goto('./');
  await ready(page);
  await page.getByRole('button', { name: 'Start camera' }).first().click();
  const card = page.getByTestId('start-error');
  // Shown straight away, without waiting for the hand model to download.
  await expect(card).toContainText('permission was denied', { timeout: 3_000 });
  await expect(card.getByRole('button', { name: 'Watch demo instead' })).toBeVisible();
  await expect(page.getByTestId('status')).toHaveText(/camera off/i);
  // The app logs the failure on purpose.
  expect(consoleErrors.some((e) => e.includes('Camera start failed'))).toBe(true);
  consoleErrors.length = 0;
});

/**
 * The whole camera path, headless: Chromium's fake camera → getUserMedia → video frames →
 * MediaPipe (wasm, GPU or CPU delegate) → pipeline. The fake camera shows a test pattern, not
 * a hand, so this proves frames flow and the hints work, not that drawing works (the fixture
 * tests cover that).
 */
for (const variant of ['main', 'worker'] as const) {
  test(`live camera (fake device), inference on the ${variant} thread`, async ({ page }) => {
    test.slow();
    await page.goto(variant === 'worker' ? './?hud&worker' : './?hud');
    await ready(page);
    await page.getByRole('button', { name: 'Start camera' }).first().click();
    await expect.poll(async () => (await status(page)).mode, { timeout: 120_000 }).toBe('camera');
    const s = await status(page);
    expect(s.inference).toBe(variant);

    const perf = () => page.evaluate(() => window.__whiteboard!.engine.getPerf());
    // Frames flow. (Headless Chromium renders WebGL in software, so the rate here says
    // nothing about real hardware; the HUD on a real machine does.)
    await expect.poll(async () => (await perf()).fps, { timeout: 20_000 }).toBeGreaterThan(0);
    await expect(page.getByTestId('camera-hint')).toHaveText(/no hand in view|too dark/i, {
      timeout: 15_000,
    });
    await expect(page.getByTestId('perf-hud')).toContainText(/[1-9]\d* fps/);

    const p = await perf();
    expect(p.inferenceP50).toBeGreaterThan(0);
    if (variant === 'main') {
      // Inference runs synchronously before the frame can be drawn, so frame→ink latency
      // can't be shorter than it. (Guards the latency measurement itself.)
      expect(p.latencyP50).toBeGreaterThanOrEqual(p.inferenceP50 * 0.9);
    }
    test.info().annotations.push({
      type: 'measured',
      description: `${s.delegate}/${variant}: ${p.fps} fps, inference p50 ${p.inferenceP50.toFixed(1)} ms, p95 ${p.inferenceP95.toFixed(1)} ms, frame→ink p50 ${p.latencyP50.toFixed(1)} ms`,
    });

    await page.getByRole('button', { name: 'Stop camera' }).click();
    await expect.poll(async () => (await status(page)).mode).toBe('idle');
  });
}
