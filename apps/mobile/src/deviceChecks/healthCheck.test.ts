import { checkHealth } from './healthCheck.ts';

test('off the iPhone the check says so', async () => {
  expect(await checkHealth(() => null)).toBe('not on this platform');
});

test('a build made before HealthKit was added shows why it failed to load', async () => {
  const load = () => {
    throw new Error('NitroModules could not be found');
  };

  expect(await checkHealth(load)).toBe('FAILED: NitroModules could not be found');
});

test('a build without the HealthKit capability shows the error iOS gives', async () => {
  const healthKit = {
    isHealthDataAvailable: () => true,
    getRequestStatusForAuthorization: () =>
      Promise.reject(new Error('Missing com.apple.developer.healthkit entitlement.')),
  };

  expect(await checkHealth(() => healthKit)).toBe(
    'FAILED: Missing com.apple.developer.healthkit entitlement.',
  );
});

test.each([
  { available: true, expected: 'available, capability present', questions: 1 },
  { available: false, expected: 'UNAVAILABLE', questions: 0 },
])(
  'with health data available: $available, the check reads $expected after $questions permission questions',
  async ({ available, expected, questions }) => {
    const getRequestStatusForAuthorization = jest.fn(() => Promise.resolve(1));

    const healthKit = { isHealthDataAvailable: () => available, getRequestStatusForAuthorization };

    expect(await checkHealth(() => healthKit)).toBe(expected);
    expect(getRequestStatusForAuthorization).toHaveBeenCalledTimes(questions);
  },
);
