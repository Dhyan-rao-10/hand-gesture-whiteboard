// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { App } from './App';

afterEach(cleanup);

test('renders the app title', () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: /hand gesture whiteboard/i })).toBeTruthy();
});
