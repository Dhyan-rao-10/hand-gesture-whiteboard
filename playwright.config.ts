import { defineConfig, devices } from '@playwright/test';

const PORT = 4174;
const CI = Boolean(process.env.CI);

/**
 * End-to-end tests against the production build (`vite build` + `vite preview`), so they
 * exercise the real bundling of the MediaPipe wasm runtime and the inference worker.
 *
 * Chromium's fake camera (`--use-fake-device-for-media-stream`) provides a moving test pattern
 * instead of a webcam, which lets the live-camera test run the whole camera → MediaPipe →
 * pipeline path headlessly. That test downloads the 7.8 MB hand model from Google's CDN.
 */
export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions: {
          args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
        },
      },
    },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !CI,
    timeout: 180_000,
  },
});
