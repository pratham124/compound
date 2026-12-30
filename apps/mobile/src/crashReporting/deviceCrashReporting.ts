import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { resolveCrashReporting, type CrashReportingModule } from './resolveCrashReporting.ts';
import type { DeviceFacts } from './scrubEvent.ts';

const appVersion = Constants.expoConfig?.version ?? 'unknown';

const androidBuild = String(Constants.expoConfig?.android?.versionCode ?? 1);

function deviceFacts(): DeviceFacts {
  return Platform.OS === 'android'
    ? {
        appVersion,
        osName: 'Android',
        osVersion: Platform.constants.Release,
        model: Platform.constants.Model,
      }
    : { appVersion, osName: 'iOS', osVersion: String(Platform.Version) };
}

export const facts = deviceFacts();

export const crashReporting = resolveCrashReporting({
  os: Platform.OS,
  loadNative: () => requireOptionalNativeModule<CrashReportingModule>('CrashReporting'),
  androidDsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  android: {
    release: `${Constants.expoConfig?.android?.package ?? 'unknown'}@${appVersion}+${androidBuild}`,
    dist: androidBuild,
  },
});
