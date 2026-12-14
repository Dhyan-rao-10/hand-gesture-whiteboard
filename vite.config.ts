import { createReadStream, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Self-host the MediaPipe Tasks wasm runtime from node_modules so the JS API and the
 * wasm binary can never drift apart (the original app loaded an unpinned CDN path).
 *
 * Both loader variants are shipped because each only works in one context. The classic
 * loader is injected as a <script> on the main thread; the ES-module loader is import()-ed
 * in module workers. A visitor only downloads the one their context uses.
 */
const WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];
const WASM_SRC = resolve(import.meta.dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
const WASM_URL_PREFIX = 'mediapipe/wasm/';

function mediapipeWasm(): Plugin {
  return {
    name: 'mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        const file = WASM_FILES.find((f) => url.endsWith(`/${WASM_URL_PREFIX}${f}`));
        if (!file) return next();
        res.setHeader(
          'Content-Type',
          file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
        );
        createReadStream(resolve(WASM_SRC, file)).pipe(res);
      });
    },
    generateBundle() {
      for (const file of WASM_FILES) {
        this.emitFile({
          type: 'asset',
          fileName: `${WASM_URL_PREFIX}${file}`,
          source: readFileSync(resolve(WASM_SRC, file)),
        });
      }
    },
  };
}

export default defineConfig({
  // Relative base so the static build works under any GitHub Pages repo path.
  base: './',
  plugins: [react(), mediapipeWasm()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
    restoreMocks: true,
  },
});
