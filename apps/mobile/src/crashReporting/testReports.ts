import * as Sentry from '@sentry/react-native';
import { requireOptionalNativeModule } from 'expo';

import type { CrashReportingModule } from './resolveCrashReporting.ts';

// Personal on purpose: neither report may arrive in Sentry with this text in it.
const PRIVATE_TEXT = 'Device check for seed.person@example.com';

/** Waits for Sentry to hand off everything it holds. False when it says it couldn't, or never says. */
function handedOff(limitMs: number) {
  return new Promise<boolean>((resolve) => {
    const limit = setTimeout(() => resolve(false), limitMs);

    void Sentry.flush().then((flushed) => {
      clearTimeout(limit);
      resolve(flushed);
    });
  });
}

export async function sendTestError(limitMs = 10_000) {
  const eventId = Sentry.captureException(new RangeError(PRIVATE_TEXT));

  return (await handedOff(limitMs))
    ? `handed to Sentry as ${eventId}`
    : `NOT confirmed as sent: ${eventId}`;
}

export function crashNatively() {
  requireOptionalNativeModule<CrashReportingModule>('CrashReporting')?.crashWithReason(
    PRIVATE_TEXT,
  );
}
