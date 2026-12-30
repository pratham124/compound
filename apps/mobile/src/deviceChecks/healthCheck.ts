import type { HealthKit } from '../health/healthKit.ts';

type HealthCheckCalls = Pick<
  HealthKit,
  'isHealthDataAvailable' | 'getRequestStatusForAuthorization'
>;

/**
 * Asks iOS whether the permission sheet would show, without showing it. iOS refuses the question when the build
 * lacks the HealthKit capability, which `isHealthDataAvailable` alone doesn't reveal.
 */
export async function checkHealth(load: () => HealthCheckCalls | null) {
  try {
    const healthKit = load();

    if (healthKit === null) {
      return 'not on this platform';
    }

    if (!healthKit.isHealthDataAvailable()) {
      return 'UNAVAILABLE';
    }

    await healthKit.getRequestStatusForAuthorization({
      toRead: ['HKCategoryTypeIdentifierSleepAnalysis'],
    });

    return 'available, capability present';
  } catch (error) {
    return `FAILED: ${error instanceof Error ? error.message : 'unknown error'}`;
  }
}
