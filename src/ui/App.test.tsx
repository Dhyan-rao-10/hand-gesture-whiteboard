// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SETTINGS_KEY } from '../app/settings';
import { buildDemoScenario } from '../fixtures/demo';
import { encodeSession } from '../vision/session';
import { App } from './App';

// The model loader is the only piece that needs a real browser (WebAssembly + WebGL). The
// camera path itself stays real, so getUserMedia errors go through the app's classification.
vi.mock('../vision/landmarker', () => ({
  createHandLandmarker: vi.fn(() =>
    Promise.resolve({ landmarker: { close: vi.fn() }, delegate: 'GPU' }),
  ),
  toObservations: vi.fn(() => []),
}));

beforeEach(() => {
  // jsdom has no canvas implementation; the renderer tolerates a null context.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 960,
    height: 540,
    right: 960,
    bottom: 540,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function drawWithMouse() {
  const surface = screen.getByTestId('board-surface');
  act(() => {
    fireEvent.pointerDown(surface, { button: 0, buttons: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(surface, { buttons: 1, clientX: 200, clientY: 150 });
    fireEvent.pointerUp(surface, { clientX: 300, clientY: 120 });
  });
}

test('renders the title, the intro and the toolbar', () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: /hand gesture whiteboard/i })).toBeTruthy();
  expect(screen.getByRole('heading', { name: /draw in the air/i })).toBeTruthy();
  expect(screen.getByRole('toolbar', { name: /drawing tools/i })).toBeTruthy();
  expect(screen.getByTestId('status').textContent).toMatch(/camera off/i);
});

test('draws with the mouse, then undo and redo', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /just draw with the mouse/i }));
  const surface = screen.getByTestId('board-surface');
  act(() => {
    fireEvent.pointerDown(surface, { button: 0, buttons: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(surface, { buttons: 1, clientX: 200, clientY: 150 });
    fireEvent.pointerMove(surface, { buttons: 1, clientX: 300, clientY: 120 });
    fireEvent.pointerUp(surface, { clientX: 300, clientY: 120 });
  });
  expect(window.__whiteboard?.strokeCount()).toBe(1);

  const undo = screen.getByRole('button', { name: 'Undo' });
  expect((undo as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(undo);
  expect(window.__whiteboard?.strokeCount()).toBe(0);
  fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
  expect(window.__whiteboard?.strokeCount()).toBe(1);
});

test('toolbar buttons switch tool and colour', () => {
  render(<App />);
  const eraser = screen.getByRole('button', { name: 'Eraser' });
  fireEvent.click(eraser);
  expect(eraser.getAttribute('aria-pressed')).toBe('true');
  const red = screen.getByRole('button', { name: 'Red' });
  fireEvent.click(red);
  expect(red.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'Pen' }).getAttribute('aria-pressed')).toBe('true');
});

test('Clear shows a toast whose Undo brings the drawing back', () => {
  render(<App />);
  drawWithMouse();
  drawWithMouse();
  fireEvent.click(screen.getByRole('button', { name: 'Clear board' }));
  expect(window.__whiteboard?.strokeCount()).toBe(0);
  expect(screen.getByTestId('toast').textContent).toMatch(/cleared 2 strokes/i);
  fireEvent.click(screen.getByText('Undo', { selector: '.notice button' }));
  expect(window.__whiteboard?.strokeCount()).toBe(2);
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('a denied camera permission shows the explanation and recovery options', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  const getUserMedia = vi.fn(() =>
    Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
  );
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia },
    configurable: true,
  });

  render(<App />);
  fireEvent.click(screen.getAllByRole('button', { name: /start camera/i })[0]!);
  const card = await waitFor(() => screen.getByTestId('start-error'));
  expect(getUserMedia).toHaveBeenCalledTimes(1);
  expect(card.textContent).toMatch(/permission was denied/i);
  expect(screen.getByTestId('status').textContent).toMatch(/camera off/i);
  expect(screen.getByRole('button', { name: /watch demo instead/i })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByTestId('start-error')).toBeNull();
});

test('settings persist, and reach calibration needs the camera', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  const panel = screen.getByRole('complementary', { name: 'Settings' });
  expect(panel).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/pinch sensitivity/i), { target: { value: '5' } });
  expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!)).toMatchObject({ sensitivity: 5 });
  expect(window.__whiteboard?.engine.pipeline.settings.gesture.pinchEnter).toBeCloseTo(0.38);
  expect(
    (screen.getByRole('button', { name: /calibrate reach/i }) as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('complementary', { name: 'Settings' })).toBeNull();
});

test('replays a recorded session file, and rejects files that are not sessions', async () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  const input = screen.getByTestId('session-file') as HTMLInputElement;

  const json = JSON.stringify(encodeSession(buildDemoScenario().frames.slice(0, 30)));
  fireEvent.change(input, {
    target: { files: [new File([json], 'clip.json', { type: 'application/json' })] },
  });
  await waitFor(() =>
    expect(screen.getByTestId('demo-badge').textContent).toMatch(/recorded session/i),
  );

  fireEvent.change(input, { target: { files: [new File(['{}'], 'nope.json')] } });
  await waitFor(() =>
    expect(screen.getByTestId('toast').textContent).toMatch(/isn't a hand-session/),
  );
});
