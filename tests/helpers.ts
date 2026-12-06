import { test as base, expect, type Page } from '@playwright/test';

/**
 * `test` with an automatic check that the page logged no errors. A test that expects an
 * error (e.g. a denied camera) removes it from `consoleErrors` before it ends.
 */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await use(errors);
      expect(errors, 'errors logged by the page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Number of committed strokes, read through the app's test handle. */
export function strokeCount(page: Page): Promise<number> {
  return page.evaluate(() => window.__whiteboard?.strokeCount() ?? -1);
}

export function status(page: Page) {
  return page.evaluate(() => window.__whiteboard!.status());
}

/** Waits until the app has mounted and exposed its test handle. */
export async function ready(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => Boolean(window.__whiteboard))).toBe(true);
}

/**
 * Counts ink pixels (anything noticeably darker than the board) on the committed-ink canvas.
 * This checks real rendering, not just the document model.
 */
export function inkPixels(page: Page): Promise<number> {
  return page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="board"] canvas');
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return -1;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 0 && d[i]! < 200) n++;
    return n;
  });
}

/** Drags across the board surface with the mouse, in fractions of its size. */
export async function drawLine(
  page: Page,
  from: [number, number],
  to: [number, number],
  steps = 12,
): Promise<void> {
  const box = (await page.getByTestId('board-surface').boundingBox())!;
  const at = ([fx, fy]: [number, number]) => [box.x + fx * box.width, box.y + fy * box.height];
  const [x0, y0] = at(from);
  const [x1, y1] = at(to);
  await page.mouse.move(x0!, y0!);
  await page.mouse.down();
  await page.mouse.move(x1!, y1!, { steps });
  await page.mouse.up();
}
