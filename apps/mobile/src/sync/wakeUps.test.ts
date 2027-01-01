import type { NetworkState } from 'expo-network';
import { AppState, type AppStateStatus } from 'react-native';

import { createSyncScheduler } from './syncScheduler.ts';
import { watchPhone } from './wakeUps.ts';

const MINUTE = 60_000;
const originalAppState = AppState.currentState;

/** A phone whose network and foreground the test controls, and a sync on it that always fails. */
function failingSyncOnPhone() {
  let network: ((state: NetworkState) => void) | null = null;
  let app: ((state: AppStateStatus) => void) | null = null;
  const passes: number[] = [];

  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    app = listener;

    return {
      remove: () => {
        app = null;
      },
    };
  });

  const scheduler = createSyncScheduler({
    pass: async () => {
      passes.push(Date.now());

      return 'failed';
    },
    ...watchPhone((listener) => {
      network = listener;

      return {
        remove: () => {
          network = null;
        },
      };
    }),
  });

  return {
    passes,
    scheduler,
    watching: () => [network, app].filter((listener) => listener !== null).length,
    connected: (isConnected: boolean) => network?.({ isConnected }),
    app: (state: AppStateStatus) => {
      AppState.currentState = state;
      app?.(state);
    },
  };
}

type Phone = ReturnType<typeof failingSyncOnPhone>;

beforeEach(() => jest.useFakeTimers({ now: 0 }));

afterEach(() => {
  AppState.currentState = originalAppState;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('retries while the network has reported nothing yet, since the phone is not known to be offline', async () => {
  const { scheduler, passes } = failingSyncOnPhone();

  scheduler.kick();
  await jest.advanceTimersByTimeAsync(5_000);
  scheduler.stop();

  expect(passes).toEqual([0, 5_000]);
});

it.each<[string, (phone: Phone) => void, (phone: Phone) => void]>([
  ['offline', (phone) => phone.connected(false), (phone) => phone.connected(true)],
  ['in the background', (phone) => phone.app('background'), (phone) => phone.app('active')],
])(
  'a retry that comes due while the phone is %s is dropped, and the end of that runs a pass at once',
  async (_state, begin, end) => {
    const phone = failingSyncOnPhone();

    phone.scheduler.kick();
    begin(phone);
    await jest.advanceTimersByTimeAsync(10 * MINUTE);
    end(phone);
    await jest.advanceTimersByTimeAsync(5_000);
    phone.scheduler.stop();

    expect(phone.passes).toEqual([0, 10 * MINUTE, 10 * MINUTE + 5_000]);
  },
);

it('stopping stops listening to the network and to the app', () => {
  const { scheduler, watching } = failingSyncOnPhone();
  const before = watching();

  scheduler.stop();

  expect(before).toBe(2);
  expect(watching()).toBe(0);
});
