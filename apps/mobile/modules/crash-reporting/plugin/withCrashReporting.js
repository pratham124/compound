const fs = require('node:fs');
const path = require('node:path');
const { IOSConfig, withAppDelegate } = require('expo/config-plugins');

const FILE = 'CompoundCrashReporting.swift';

const START = '    CompoundCrashReporting.start()\n';

const REACT_NATIVE_SETUP = '    let delegate = ReactNativeDelegate()';

/**
 * Starts crash reporting before anything else in the app's launch.
 *
 * @param {string} appDelegate
 */
function startCrashReportingFirst(appDelegate) {
  if (appDelegate.includes(START)) {
    return appDelegate;
  }

  if (!appDelegate.includes(REACT_NATIVE_SETUP)) {
    throw new Error(
      `withCrashReporting can't find "${REACT_NATIVE_SETUP.trim()}" in AppDelegate.swift, so crash reporting would never start. Expo's template has changed: update the plugin.`,
    );
  }

  return appDelegate.replace(REACT_NATIVE_SETUP, START + REACT_NATIVE_SETUP);
}

/** @type {import('expo/config-plugins').ConfigPlugin} */
function withCrashReporting(config) {
  const withSource = IOSConfig.XcodeProjectFile.withBuildSourceFile(config, {
    filePath: FILE,
    contents: fs.readFileSync(path.join(__dirname, '..', 'ios', FILE), 'utf8'),
    overwrite: true,
  });

  return withAppDelegate(withSource, (mod) => {
    mod.modResults.contents = startCrashReportingFirst(mod.modResults.contents);

    return mod;
  });
}

module.exports = Object.assign(withCrashReporting, { startCrashReportingFirst });
