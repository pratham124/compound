import type { NetworkState } from 'expo-network';
import { AppState } from 'react-native';

import type { SyncTriggers, WakeUp } from './syncScheduler.ts';

type NetworkListener = (listener: (state: NetworkState) => void) => { remove: () => void };

export function whenConnected(addListener: NetworkListener): WakeUp {
  return (kick) => {
    const subscription = addListener((state) => {
      if (state.isConnected === true) {
        kick();
      }
    });

    return () => subscription.remove();
  };
}

export const whenForeground: WakeUp = (kick) => {
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      kick();
    }
  });

  return () => subscription.remove();
};

/**
 * Retries only while the app is in front and the phone isn't known to be offline. The wake-ups come with it because they
 * are what resumes a sync that waited for either.
 */
export function watchPhone(
  addListener: NetworkListener,
): SyncTriggers & { isOffline: () => boolean } {
  let offline = false;

  return {
    wakeUps: [
      whenConnected((listener) =>
        addListener((state) => {
          offline = state.isConnected === false;
          listener(state);
        }),
      ),
      whenForeground,
    ],
    canRetry: () => AppState.currentState === 'active' && !offline,
    isOffline: () => offline,
  };
}
