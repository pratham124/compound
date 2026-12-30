import { healthKitFor } from './healthKit.ts';

test('on Android the HealthKit library is never loaded', () => {
  const load = () => {
    throw new Error('loaded');
  };

  expect(healthKitFor({ os: 'android', load })).toBeNull();
});

test('on an iPhone callers get the library itself', () => {
  const library = { isHealthDataAvailable: () => true };

  expect(healthKitFor({ os: 'ios', load: () => library })).toBe(library);
});
