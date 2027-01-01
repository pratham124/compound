import type { HealthDevice } from './deviceHealthSync.ts';
import { createHealthSync } from './healthSync.ts';

async function never(): Promise<never> {
  throw new Error('A phone without Apple Health has nothing to sync');
}

const device: HealthDevice = {
  sync: createHealthSync({
    source: null,
    getHealthSyncStore: never,
    getCookie: never,
    api: { whoIs: never, upload: never },
    appVersion: 'test',
    wakeUps: [],
    canRetry: () => false,
    isOffline: () => false,
  }),
  syncStatus: never,
  openHealthApp: never,
};

/** For tests of other things on Settings: a phone without Apple Health. */
export const noAppleHealth = () => device;
