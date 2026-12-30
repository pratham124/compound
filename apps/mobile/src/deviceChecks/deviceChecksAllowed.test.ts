import { deviceChecksAllowed } from './deviceChecksAllowed.ts';

test.each([
  ['a development build', { dev: true, buildKind: undefined }, true],
  ['an internal Release build', { dev: false, buildKind: 'internal' }, true],
  ['a store build', { dev: false, buildKind: 'production' }, false],
  ['a Release build that names no kind', { dev: false, buildKind: undefined }, false],
])('in %s, whether the device checks open', (_name, build, allowed) => {
  expect(deviceChecksAllowed(build)).toBe(allowed);
});
