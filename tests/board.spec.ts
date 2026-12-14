import { buildDemoScenario } from '../src/fixtures/demo';
import { encodeSession } from '../src/vision/session';
import { drawLine, expect, inkPixels, ready, status, strokeCount, test } from './helpers';

test('loads, shows the intro, and every button has an accessible name', async ({ page }) => {
  await page.goto('./');
  await ready(page);
  await expect(page.getByRole('heading', { name: 'Draw in the air' })).toBeVisible();
  const toolbar = page.getByRole('toolbar', { name: 'Drawing tools' });
  await expect(toolbar.getByRole('button')).toHaveCount(12);
  await expect(toolbar.getByRole('button', { name: 'Pen', exact: true })).toBeVisible();
  await expect(page.getByTestId('status')).toHaveText(/camera off/i);
  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll('button')]
      .filter((b) => !(b.getAttribute('aria-label') || b.textContent?.trim()))
      .map((b) => b.outerHTML),
  );
  expect(unnamed).toEqual([]);
});

test('draws with the mouse; undo and redo with the toolbar and the keyboard', async ({ page }) => {
  await page.goto('./');
  await ready(page);
  await page.getByRole('button', { name: 'Just draw with the mouse' }).click();
  expect(await inkPixels(page)).toBe(0);

  await drawLine(page, [0.2, 0.3], [0.6, 0.5]);
  await drawLine(page, [0.3, 0.6], [0.7, 0.2]);
  expect(await strokeCount(page)).toBe(2);
  await expect.poll(() => inkPixels(page)).toBeGreaterThan(500);

  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await strokeCount(page)).toBe(1);
  await page.keyboard.press('Control+Shift+Z');
  expect(await strokeCount(page)).toBe(2);
  await page.keyboard.press('Control+Z');
  await page.keyboard.press('Control+Z');
  expect(await strokeCount(page)).toBe(0);
  await expect.poll(() => inkPixels(page)).toBe(0);
});

test('Clear is undoable from its toast', async ({ page }) => {
  await page.goto('./');
  await ready(page);
  await page.getByRole('button', { name: 'Just draw with the mouse' }).click();
  await drawLine(page, [0.2, 0.3], [0.6, 0.5]);
  await page.getByRole('button', { name: 'Clear board' }).click();
  expect(await strokeCount(page)).toBe(0);
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('Cleared 1 stroke');
  await toast.getByRole('button', { name: 'Undo' }).click();
  expect(await strokeCount(page)).toBe(1);
});

test('the eraser removes a stroke it crosses', async ({ page }) => {
  await page.goto('./');
  await ready(page);
  await page.getByRole('button', { name: 'Just draw with the mouse' }).click();
  await drawLine(page, [0.2, 0.4], [0.8, 0.4]);
  await drawLine(page, [0.2, 0.7], [0.8, 0.7]);
  await page.keyboard.press('e');
  await drawLine(page, [0.5, 0.2], [0.5, 0.5]);
  expect(await strokeCount(page)).toBe(1);
});

test('resizing the window rescales the drawing instead of losing it', async ({ page }) => {
  await page.goto('./');
  await ready(page);
  await page.getByRole('button', { name: 'Just draw with the mouse' }).click();
  await drawLine(page, [0.1, 0.2], [0.9, 0.6]);
  const before = (await page.getByTestId('board').boundingBox())!;
  await page.setViewportSize({ width: 760, height: 900 });
  await expect
    .poll(async () => (await page.getByTestId('board').boundingBox())!.width)
    .toBeLessThan(before.width);
  const after = (await page.getByTestId('board').boundingBox())!;
  expect(after.width / after.height).toBeCloseTo(16 / 9, 1);
  expect(after.x + after.width).toBeLessThanOrEqual(760);
  expect(await strokeCount(page)).toBe(1);
  await expect.poll(() => inkPixels(page)).toBeGreaterThan(200);
});

test('the synthetic demo draws by itself and presses toolbar buttons hands-free', async ({
  page,
}) => {
  test.slow(); // the demo plays in real time (~24 s)
  await page.goto('./?demo');
  await ready(page);
  await expect(page.getByTestId('demo-badge')).toContainText('Synthetic demo');
  await expect
    .poll(async () => (await status(page)).replayFinished, { timeout: 60_000 })
    .toBe(true);
  expect(await strokeCount(page)).toBe(13);
  // The last air click chose blue, and the Blue button shows it.
  await expect(page.getByRole('button', { name: 'Blue' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => inkPixels(page)).toBeGreaterThan(2000);
});

test('replays a recorded session file chosen in Settings', async ({ page }) => {
  await page.goto('./?settings');
  await ready(page);
  const frames = buildDemoScenario().frames.slice(0, 200); // the house, about 6.6 s
  await page.getByTestId('session-file').setInputFiles({
    name: 'clip.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(encodeSession(frames))),
  });
  await expect(page.getByTestId('demo-badge')).toContainText('Recorded session');
  await expect.poll(() => strokeCount(page), { timeout: 20_000 }).toBeGreaterThan(0);
});

test('settings survive a reload', async ({ page }) => {
  await page.goto('./');
  await ready(page);
  const toggle = page.getByRole('button', { name: 'Settings', exact: true });
  await toggle.click();
  await page.getByLabel('Smoothing').fill('5');
  await page.reload();
  await ready(page);
  await toggle.click();
  await expect(page.getByLabel('Smoothing')).toHaveValue('5');
  const cutoff = await page.evaluate(
    () => window.__whiteboard!.engine.pipeline.settings.filter.minCutoff,
  );
  expect(cutoff).toBeLessThan(0.5);
});
