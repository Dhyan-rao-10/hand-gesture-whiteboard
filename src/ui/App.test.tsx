// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './App';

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

afterEach(cleanup);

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
