import type { Platform } from 'react-native';
import { z } from 'zod';

import { SentryDsn } from './sentryDsn.ts';
import { BuildKind } from './sentryInfoPlist.ts';

const InstalledConfig = z.object({
  dsn: SentryDsn,
  environment: BuildKind,
  release: z.string(),
  dist: z.string(),
});

/** What `modules/crash-reporting` (iOS only) offers. */
export type CrashReportingModule = {
  /** An `InstalledConfig` read from the app's Info.plist, or null when the app was built without a DSN. */
  config(): Record<string, string> | null;
  /** Crashes the app with this text as the reason, in development and internal builds only. */
  crashWithReason(reason: string): void;
};

export type CrashReporting =
  | { kind: 'off'; reason: 'no-dsn' | 'unusable-settings' }
  | ({ kind: 'on'; via: 'native' | 'javascript' } & z.infer<typeof InstalledConfig>);

function reportThrough(
  via: 'native' | 'javascript',
  settings: Record<string, string> | null,
): CrashReporting {
  if (settings === null) {
    return { kind: 'off', reason: 'no-dsn' };
  }

  const usable = InstalledConfig.safeParse(settings);

  return usable.success
    ? { kind: 'on', via, ...usable.data }
    : { kind: 'off', reason: 'unusable-settings' };
}

/**
 * On iOS the installed build decides, never `.env`: native code has already started reporting, or not, from the
 * same Info.plist, and JavaScript errors sent through a reporter that never started are dropped silently.
 */
export function resolveCrashReporting({
  os,
  loadNative,
  androidDsn = '',
  android,
}: {
  os: typeof Platform.OS;
  loadNative: () => Pick<CrashReportingModule, 'config'> | null;
  androidDsn: string | undefined;
  android: { release: string; dist: string };
}): CrashReporting {
  if (os === 'ios') {
    return reportThrough('native', loadNative()?.config() ?? null);
  }

  return reportThrough(
    'javascript',
    androidDsn === '' ? null : { dsn: androidDsn, environment: 'development', ...android },
  );
}
