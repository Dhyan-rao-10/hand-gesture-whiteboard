import { expect, test } from 'vitest';
import { classifyCameraError } from './camera';

test.each([
  ['NotAllowedError', 'camera-denied'],
  ['SecurityError', 'camera-denied'],
  ['NotFoundError', 'camera-missing'],
  ['OverconstrainedError', 'camera-missing'],
  ['NotReadableError', 'camera-busy'],
  ['AbortError', 'camera-busy'],
  ['SomethingElse', 'unknown'],
] as const)('%s → %s', (name, kind) => {
  expect(classifyCameraError(new DOMException('x', name)).kind).toBe(kind);
});

test('works with error-like objects that are not Error instances', () => {
  // Some environments' DOMException doesn't inherit from Error.
  expect(classifyCameraError({ name: 'NotAllowedError', message: 'nope' }).kind).toBe(
    'camera-denied',
  );
  const e = classifyCameraError({ name: 'Weird', message: 'details' });
  expect(e).toMatchObject({ kind: 'unknown', message: 'details' });
  expect(classifyCameraError('plain string').message).toBe('plain string');
  expect(classifyCameraError(null).kind).toBe('unknown');
});
