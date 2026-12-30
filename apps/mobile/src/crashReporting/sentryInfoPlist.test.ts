import { sentryInfoPlist } from './sentryInfoPlist.ts';

const DSN = 'https://0123abcd@o1.ingest.us.sentry.io/4501';

test('a development build needs no DSN, even on EAS', () => {
  expect(sentryInfoPlist({ EAS_BUILD: 'true' })).toEqual({});

  expect(sentryInfoPlist({ EAS_BUILD: 'true', EXPO_PUBLIC_BUILD_KIND: 'development' })).toEqual({});
});

test('an internal build carries its DSN and environment', () => {
  expect(sentryInfoPlist({ SENTRY_IOS_DSN: DSN, EXPO_PUBLIC_BUILD_KIND: 'internal' })).toEqual({
    CompoundSentryDsn: DSN,
    CompoundSentryEnvironment: 'internal',
  });
});

describe.each(['internal', 'production'])('%s, with no DSN', (kind) => {
  test.each([
    ['on EAS', { EAS_BUILD: 'true' }],
    ['on CI', { CI: 'true' }],
    ['on a CI that sets 1', { CI: '1' }],
  ])('%s the build fails', (_where, server) => {
    const env = { ...server, EXPO_PUBLIC_BUILD_KIND: kind };

    expect(() => sentryInfoPlist(env)).toThrow('SENTRY_IOS_DSN');
    expect(() => sentryInfoPlist({ ...env, SENTRY_IOS_DSN: '' })).toThrow('SENTRY_IOS_DSN');
  });

  test('on a laptop the config still loads, so eas build can start', () => {
    expect(sentryInfoPlist({ EXPO_PUBLIC_BUILD_KIND: kind })).toEqual({});
  });
});

test('a misspelled build kind fails on a laptop too', () => {
  expect(() => sentryInfoPlist({ EXPO_PUBLIC_BUILD_KIND: 'interal' })).toThrow(
    'EXPO_PUBLIC_BUILD_KIND',
  );
});

test('a DSN without a build kind fails, so a store build cannot pass as internal', () => {
  expect(() => sentryInfoPlist({ SENTRY_IOS_DSN: DSN })).toThrow('EXPO_PUBLIC_BUILD_KIND');
});

test('a DSN Sentry cannot use fails, on a laptop too', () => {
  expect(() =>
    sentryInfoPlist({
      SENTRY_IOS_DSN: 'https://sentry.io/4501',
      EXPO_PUBLIC_BUILD_KIND: 'internal',
    }),
  ).toThrow('SENTRY_IOS_DSN');
});
