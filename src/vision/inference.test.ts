import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createInferenceBackend,
  WorkerBackend,
  type InferenceBackend,
  type WorkerLike,
} from './inference';
import type { FromWorker, ToWorker } from './workerProtocol';

/** A fake worker: records messages; the test decides what it answers. */
class FakeWorker implements WorkerLike {
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  sent: ToWorker[] = [];
  terminated = false;
  constructor(private readonly reply: (msg: ToWorker, w: FakeWorker) => void = () => {}) {}
  postMessage(msg: ToWorker): void {
    this.sent.push(msg);
    queueMicrotask(() => this.reply(msg, this));
  }
  emit(data: FromWorker): void {
    this.onmessage?.({ data } as MessageEvent<FromWorker>);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const video = {} as HTMLVideoElement;
const bitmap = () => Promise.resolve({ close() {} } as unknown as ImageBitmap);

/** A worker that loads fine and answers every frame with one empty result. */
const healthy = () =>
  new FakeWorker((msg, w) => {
    if (msg.type === 'init') w.emit({ type: 'ready', delegate: 'GPU' });
    if (msg.type === 'frame') w.emit({ type: 'result', hands: [], inferenceMs: 7 });
  });

afterEach(() => vi.useRealTimers());

describe('WorkerBackend', () => {
  test('initialises, then round-trips frames', async () => {
    const w = healthy();
    const b = await WorkerBackend.create('http://x/', { makeWorker: () => w, toBitmap: bitmap });
    expect(b.delegate).toBe('GPU');
    expect(w.sent[0]).toEqual({ type: 'init', baseUrl: 'http://x/' });
    const r = await b.detect(video, 100);
    expect(r).toEqual({ hands: [], inferenceMs: 7 });
    expect(w.sent[1]).toMatchObject({ type: 'frame', ts: 100 });
  });

  test('drops frames while one is in flight instead of queueing them', async () => {
    const w = healthy();
    const b = await WorkerBackend.create('http://x/', { makeWorker: () => w, toBitmap: bitmap });
    const first = b.detect(video, 1);
    expect(first).not.toBeNull();
    expect(b.detect(video, 2)).toBeNull();
    await first;
    expect(b.detect(video, 3)).not.toBeNull();
  });

  test('a frame error rejects that frame and frees the worker', async () => {
    let fail = true;
    const w = new FakeWorker((msg, fw) => {
      if (msg.type === 'init') fw.emit({ type: 'ready', delegate: 'CPU' });
      if (msg.type === 'frame') {
        fw.emit(
          fail
            ? { type: 'frame-error', message: 'bad frame' }
            : { type: 'result', hands: [], inferenceMs: 1 },
        );
      }
    });
    const b = await WorkerBackend.create('http://x/', { makeWorker: () => w, toBitmap: bitmap });
    await expect(b.detect(video, 1)).rejects.toThrow('bad frame');
    fail = false;
    await expect(b.detect(video, 2)).resolves.toMatchObject({ inferenceMs: 1 });
  });

  test('init failure rejects with a model-failed StartError and terminates the worker', async () => {
    const w = new FakeWorker((msg, fw) => {
      if (msg.type === 'init') fw.emit({ type: 'init-error', message: 'no WebGL' });
    });
    await expect(WorkerBackend.create('http://x/', { makeWorker: () => w })).rejects.toMatchObject({
      kind: 'model-failed',
      message: expect.stringContaining('no WebGL'),
    });
    expect(w.terminated).toBe(true);
  });

  test('init times out if the worker never answers', async () => {
    vi.useFakeTimers();
    const w = new FakeWorker();
    const p = WorkerBackend.create('http://x/', { makeWorker: () => w, initTimeoutMs: 1000 });
    const assertion = expect(p).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(w.terminated).toBe(true);
  });
});

describe('createInferenceBackend', () => {
  const fake = (mode: 'main' | 'worker'): InferenceBackend => ({
    mode,
    delegate: 'GPU',
    detect: () => ({ hands: [], inferenceMs: 0 }),
    close: () => {},
  });

  test('uses the main thread unless the worker is asked for', async () => {
    const createWorker = vi.fn(() => Promise.resolve(fake('worker')));
    const b = await createInferenceBackend({
      baseUrl: '/',
      preferWorker: false,
      createWorker,
      createMain: () => Promise.resolve(fake('main')),
      workerSupported: () => true,
    });
    expect(b.mode).toBe('main');
    expect(createWorker).not.toHaveBeenCalled();
  });

  test('uses the worker when asked for and supported', async () => {
    const b = await createInferenceBackend({
      baseUrl: '/',
      preferWorker: true,
      createWorker: () => Promise.resolve(fake('worker')),
      createMain: () => Promise.resolve(fake('main')),
      workerSupported: () => true,
    });
    expect(b.mode).toBe('worker');
  });

  test('falls back to the main thread when the worker fails or is unsupported', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = await createInferenceBackend({
      baseUrl: '/',
      preferWorker: true,
      createWorker: () => Promise.reject(new Error('nope')),
      createMain: () => Promise.resolve(fake('main')),
      workerSupported: () => true,
    });
    expect(failing.mode).toBe('main');
    expect(warn).toHaveBeenCalledTimes(1);

    const unsupported = await createInferenceBackend({
      baseUrl: '/',
      preferWorker: true,
      createWorker: () => Promise.resolve(fake('worker')),
      createMain: () => Promise.resolve(fake('main')),
      workerSupported: () => false,
    });
    expect(unsupported.mode).toBe('main');
  });
});
