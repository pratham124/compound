import { resolveCrashReporting } from './resolveCrashReporting.ts';

const DSN = 'https://key@o1.ingest.sentry.io/1';

const DSN_WITH_SECRET = 'https://key:secret@o1.ingest.sentry.io/1';

const android = { release: 'com.pratham124.compound@1.0.0+1', dist: '1' };

const installed = {
  dsn: DSN,
  environment: 'internal',
  release: 'com.pratham124.compound@1.0.0+7',
  dist: '7',
};

function onIphone(config: Record<string, string>) {
  return resolveCrashReporting({
    os: 'ios',
    loadNative: () => ({ config: () => config }),
    androidDsn: undefined,
    android,
  });
}

function onAndroid(androidDsn: string) {
  return resolveCrashReporting({ os: 'android', loadNative: () => null, androidDsn, android });
}

test('an iPhone build reports with the settings it was built with', () => {
  expect(onIphone(installed)).toEqual({ kind: 'on', via: 'native', ...installed });
});

test.each([
  ['built without a DSN', () => ({ config: () => null })],
  ['built before the crash module existed', () => null],
])("an iPhone app %s stays off, whatever the laptop's .env says", (_name, loadNative) => {
  expect(resolveCrashReporting({ os: 'ios', loadNative, androidDsn: DSN, android })).toEqual({
    kind: 'off',
    reason: 'no-dsn',
  });
});

test('the Android dev app reports from JavaScript only when .env has a DSN', () => {
  expect(onAndroid(DSN)).toEqual({
    kind: 'on',
    via: 'javascript',
    dsn: DSN,
    environment: 'development',
    ...android,
  });

  expect(onAndroid('')).toEqual({ kind: 'off', reason: 'no-dsn' });
});

test.each([
  [
    'an iPhone build with a secret in its DSN',
    () => onIphone({ ...installed, dsn: DSN_WITH_SECRET }),
  ],
  ['an iPhone build of an unknown kind', () => onIphone({ ...installed, environment: 'beta' })],
  ['the Android app with a secret in its DSN', () => onAndroid(DSN_WITH_SECRET)],
])('%s stays off and says its settings are unusable', (_name, resolve) => {
  expect(resolve()).toEqual({ kind: 'off', reason: 'unusable-settings' });
});
