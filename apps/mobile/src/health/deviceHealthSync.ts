import Constants from 'expo-constants';
import { addNetworkStateListener } from 'expo-network';
import { AppState, Linking } from 'react-native';

import { authClient } from '../auth/authClient.ts';
import { whenConnected } from '../sync/OutboxSync.tsx';
import { getLocalDatabase } from '../localDatabase/getLocalDatabase.ts';
import { createHealthApi, type HealthApi } from './healthApi.ts';
import { healthKit } from './healthKit.ts';
import { createHealthSource } from './healthSource.ts';
import { createHealthSync, type HealthSync } from './healthSync.ts';
import { createHealthSyncStore } from './healthSyncStore.ts';

/** A background wake gives the app about 25 seconds in all. */
const REQUEST_TIMEOUT_MS = 10_000;

/** What the Apple Health screens need from the phone, so tests can stand in for it. */
export type HealthDevice = {
  sync: Omit<HealthSync, 'settled'>;
  syncStatus: HealthApi['syncStatus'];
  openHealthApp: () => Promise<void>;
};

function createDevice(): HealthDevice {
  const library = healthKit();

  const api = createHealthApi({
    baseUrl: process.env.EXPO_PUBLIC_API_URL,
    fetch: (input, init) => globalThis.fetch(input, init),
    timeoutMs: REQUEST_TIMEOUT_MS,
  });

  return {
    sync: createHealthSync({
      source: library === null ? null : createHealthSource(library),
      getHealthSyncStore: async () => createHealthSyncStore(await getLocalDatabase()),
      api,
      getCookie: async () => authClient.getCookie(),
      appVersion: Constants.expoConfig?.version ?? 'unknown',
    }),
    syncStatus: (cookie) => api.syncStatus(cookie),
    openHealthApp: async () => {
      await Linking.openURL('x-apple-health://');
    },
  };
}

let device: HealthDevice | undefined;

/** One for the whole app, so the screens and the background wakes share one queue. */
export function deviceHealth(): HealthDevice {
  device ??= createDevice();

  return device;
}

export function startDeviceHealthSync() {
  const { sync } = deviceHealth();

  if (!sync.available) {
    return;
  }

  whenConnected(addNetworkStateListener)(sync.kick);

  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      sync.kick();
    }
  });

  sync.kick();
}
