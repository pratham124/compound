import { startCrashReportingFirst } from '../../modules/crash-reporting/plugin/withCrashReporting.js';

const APP_DELEGATE = `  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
`;

const PATCHED = `  ) -> Bool {
    CompoundCrashReporting.start()
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
`;

test('crash reporting starts before React Native, once, however often prebuild runs', () => {
  expect(startCrashReportingFirst(APP_DELEGATE)).toBe(PATCHED);
  expect(startCrashReportingFirst(PATCHED)).toBe(PATCHED);
});

test('a changed Expo template fails the build instead of leaving crash reporting off', () => {
  expect(() => startCrashReportingFirst('class AppDelegate {}')).toThrow('update the plugin');
});
