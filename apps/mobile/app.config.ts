import type { ConfigContext, ExpoConfig } from 'expo/config';

import { sentryInfoPlist } from './src/crashReporting/sentryInfoPlist.ts';

export default function appConfig({ config }: ConfigContext): Partial<ExpoConfig> {
  const sentry = sentryInfoPlist({
    SENTRY_IOS_DSN: process.env['SENTRY_IOS_DSN'],
    EXPO_PUBLIC_BUILD_KIND: process.env['EXPO_PUBLIC_BUILD_KIND'],
    EAS_BUILD: process.env['EAS_BUILD'],
    CI: process.env['CI'],
  });

  return {
    ...config,
    ios: { ...config.ios, infoPlist: { ...config.ios?.infoPlist, ...sentry } },
  };
}
