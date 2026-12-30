import { z } from 'zod';

import { SentryDsn } from './sentryDsn.ts';

export const BuildKind = z.enum(['development', 'internal', 'production']);

export type BuildKind = z.infer<typeof BuildKind>;

const ReportingBuild = z.object({
  SENTRY_IOS_DSN: SentryDsn,
  EXPO_PUBLIC_BUILD_KIND: BuildKind,
});

type BuildEnv = {
  SENTRY_IOS_DSN?: string | undefined;
  EXPO_PUBLIC_BUILD_KIND?: string | undefined;
  EAS_BUILD?: string | undefined;
  CI?: string | undefined;
};

/**
 * The Info.plist keys the native crash reporter starts from. On EAS or CI only a development build may leave the DSN
 * out: any other kind fails, because an iPhone build with reporting silently off looks the same as a working one.
 * Elsewhere any kind may, because `eas build` reads this config on the laptop first, where EAS's variables aren't set.
 */
export function sentryInfoPlist({
  SENTRY_IOS_DSN: dsn = '',
  EXPO_PUBLIC_BUILD_KIND: kind = '',
  EAS_BUILD: easBuild,
  CI: ci,
}: BuildEnv) {
  const onBuildServer = easBuild === 'true' || ci === 'true' || ci === '1';

  const mayOmitDsn =
    kind === '' || kind === 'development' || (!onBuildServer && BuildKind.safeParse(kind).success);

  if (dsn === '' && mayOmitDsn) {
    return {};
  }

  const build = ReportingBuild.parse({ SENTRY_IOS_DSN: dsn, EXPO_PUBLIC_BUILD_KIND: kind });

  return {
    CompoundSentryDsn: build.SENTRY_IOS_DSN,
    CompoundSentryEnvironment: build.EXPO_PUBLIC_BUILD_KIND,
  };
}
