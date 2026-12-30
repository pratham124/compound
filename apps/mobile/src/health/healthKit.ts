import { Platform } from 'react-native';

export type HealthKit = typeof import('@kingstinct/react-native-healthkit');

/**
 * Null anywhere but iOS, so every caller has to say what happens without HealthKit. The library stays unloaded
 * there: its own Android stand-ins return empty results that look like real ones, and log a warning.
 */
export function healthKitFor<Library>({
  os,
  load,
}: {
  os: typeof Platform.OS;
  load: () => Library;
}): Library | null {
  return os === 'ios' ? load() : null;
}

/** The one way to reach HealthKit. Its iOS code needs the native module as soon as it loads, so it loads on first use. */
export function healthKit() {
  return healthKitFor<HealthKit>({
    os: Platform.OS,
    load: () => require('@kingstinct/react-native-healthkit'),
  });
}
