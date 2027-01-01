import { UserId, type HealthUpload } from '@compound/contracts';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { Alert, Dimensions, StyleSheet } from 'react-native';

import AppleHealth from '../../app/settings/apple-health.tsx';
import Settings from '../../app/settings.tsx';
import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { WorkoutStoreContext } from '../workout/WorkoutStoreContext.ts';
import { createWorkoutStore } from '../workout/workoutStore.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import type { HealthDevice } from './deviceHealthSync.ts';
import { fakeAppleHealth } from './fakeAppleHealth.ts';
import { createHealthSource } from './healthSource.ts';
import { createHealthSync } from './healthSync.ts';
import { createHealthSyncStore } from './healthSyncStore.ts';
import { HealthDeviceContext } from './useHealthConnection.ts';

const ada = UserId.parse('00000000-0000-4000-8000-000000000001');
const grace = UserId.parse('00000000-0000-4000-8000-000000000002');
const MINUTE = 60_000;

let stopSync = () => {};

const signedIn: ShellAuthClient = {
  useSession: () => ({
    data: { user: { id: ada, name: 'Ada', email: 'ada@example.com' } },
    isPending: false,
  }),
  getCookie: async () => 'session=ada',
  signOut: async () => undefined,
};

/** The screens on a phone with a real queue and database, whose server last heard from it `syncedAgo` ms ago. */
async function phone({
  syncedAgo = 0,
  serverSyncedAgo = null,
  hasHealth = true,
  online = true,
  syncStatus = async () => ({
    lastSyncedAt: serverSyncedAgo === null ? null : Date.now() - serverSyncedAgo,
  }),
}: {
  syncedAgo?: number;
  serverSyncedAgo?: number | null;
  hasHealth?: boolean;
  /** Whether uploads reach the server. */
  online?: boolean;
  syncStatus?: HealthDevice['syncStatus'];
} = {}) {
  const { db } = openTestDatabase();
  const health = fakeAppleHealth();
  const uploads: HealthUpload[] = [];
  let openedHealthApp = 0;

  await migrateLocalDatabase(db);

  const sync = createHealthSync({
    source: hasHealth ? createHealthSource(health.library) : null,
    getHealthSyncStore: async () => createHealthSyncStore(db),
    getCookie: signedIn.getCookie,
    api: {
      whoIs: async () => ada,
      upload: async (_cookie, upload) => {
        if (!online) {
          throw new Error('offline');
        }

        uploads.push(upload);

        return { kind: 'stored', status: { lastSyncedAt: Date.now() - syncedAgo } };
      },
    },
    appVersion: '1.0.0',
    wakeUps: [],
    canRetry: () => false,
    isOffline: () => false,
  });

  stopSync = () => sync.stop();

  const device: HealthDevice = {
    sync,
    syncStatus,
    openHealthApp: async () => {
      openedHealthApp += 1;
    },
  };

  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () =>
      Response.json({ timeZone: 'America/Toronto', units: 'metric' }),
    );

  function Phone({ children }: { children: ReactNode }) {
    return (
      <WorkoutStoreContext value={async () => createWorkoutStore(db, ada)}>
        <HealthDeviceContext value={() => device}>
          <AuthClientContext value={signedIn}>{children}</AuthClientContext>
        </HealthDeviceContext>
      </WorkoutStoreContext>
    );
  }

  return {
    sync,
    health,
    uploads,
    openedHealthApp: () => openedHealthApp,
    open: (initialUrl: string) =>
      renderRouter(
        { settings: Settings, 'settings/apple-health': AppleHealth },
        { initialUrl, wrapper: Phone },
      ),
  };
}

/** Answers every question the screen asks, and keeps what it said. */
function answerWith(choice: 'Sync' | 'Cancel') {
  const asked: string[] = [];

  jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons) => {
    asked.push(`${title} ${message}`);
    buttons?.find(({ text }) => text === choice)?.onPress?.();
  });

  return asked;
}

function setFontScale(fontScale: number) {
  Dimensions.set({ window: { width: 390, height: 844, scale: 3, fontScale } });
}

afterEach(() => {
  stopSync();
  setFontScale(1);
  jest.restoreAllMocks();
});

const connectButton = () => screen.findByRole('button', { name: 'Connect Apple Health' });

const checkButton = () => screen.findByRole('button', { name: 'Check Health permissions' });

describe('the Apple Health screen', () => {
  it('shows when sync last ran, only the four things read, and where to change it', async () => {
    const { sync, open } = await phone({ syncedAgo: 8 * MINUTE });

    await sync.connect(ada, () => true);
    await sync.settled();
    await open('/settings/apple-health');

    expect(await screen.findByText('8 min ago')).toBeOnTheScreen();

    for (const words of [
      'Sleep',
      'Time asleep and in bed, with stages',
      'Steps',
      'Daily totals',
      'Resting heart rate',
      'HRV',
      'Change what Compound can read in Health: Profile → Apps → Compound.',
    ]) {
      expect(screen.getByText(words)).toBeOnTheScreen();
    }

    expect(screen.queryByText('Workouts')).toBeNull();
    expect(screen.queryByText(/all-day heart rate/i)).toBeNull();
  });

  it.each([
    [1, 'row'],
    [2, 'column'],
  ])(
    'at a text scale of %i lays the last sync time and its label out in a %s',
    async (scale, direction) => {
      const { open } = await phone();

      setFontScale(scale);
      await open('/settings/apple-health');

      expect(StyleSheet.flatten(screen.getByTestId('last-sync').props.style).flexDirection).toBe(
        direction,
      );
    },
  );

  it('connects once the person agrees to the account named, and shows the sync that follows', async () => {
    const { open, health, openedHealthApp } = await phone();
    const asked = answerWith('Sync');

    await open('/settings/apple-health');
    expect(await screen.findByText('Never')).toBeOnTheScreen();

    await fireEvent.press(await connectButton());

    expect(await screen.findByText('<1 min ago')).toBeOnTheScreen();
    expect(asked).toEqual([
      'Sync Apple Health to this account? Compound will copy the last 90 days of sleep, hourly steps, resting heart rate and HRV from this iPhone to ada@example.com, and anything new after that.',
    ]);
    expect([...health.askedFor()].sort()).toEqual([
      'HKCategoryTypeIdentifierSleepAnalysis',
      'HKQuantityTypeIdentifierHeartRateVariabilitySDNN',
      'HKQuantityTypeIdentifierRestingHeartRate',
      'HKQuantityTypeIdentifierStepCount',
    ]);
    expect(health.phone.sheetShown).toBe(1);
    expect(openedHealthApp()).toBe(0);
    expect(await checkButton()).toBeOnTheScreen();
  });

  it("warns that someone else's sync will stop, and changes nothing when the person cancels", async () => {
    const { sync, open, uploads } = await phone();

    await sync.connect(grace, () => true);
    await sync.settled();
    uploads.length = 0;

    const asked = answerWith('Cancel');

    await open('/settings/apple-health');
    await screen.findByText('Never');
    await fireEvent.press(await connectButton());
    await waitFor(async () => expect(await connectButton()).toBeEnabled());

    expect(asked).toEqual([
      expect.stringContaining('will stop syncing to the account it syncs to now'),
    ]);
    expect((await sync.connectionOf(grace))?.userId).toBe(grace);
    expect(uploads).toEqual([]);
  });

  it('opens the Health app once iOS has nothing left to ask, since only it can change the answer', async () => {
    const { sync, open, openedHealthApp } = await phone();

    await sync.connect(ada, () => true);
    await open('/settings/apple-health');
    await fireEvent.press(await checkButton());

    await waitFor(() => expect(openedHealthApp()).toBe(1));
  });

  it('says so when permissions cannot be opened, and can be tried again', async () => {
    const { open, health } = await phone();

    answerWith('Sync');
    jest.spyOn(health.library, 'requestAuthorization').mockRejectedValueOnce(new Error('not now'));
    await open('/settings/apple-health');
    await fireEvent.press(await connectButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't open Health permissions. Try again.",
    );

    await fireEvent.press(await connectButton());

    expect(await screen.findByText('<1 min ago')).toBeOnTheScreen();
    expect(health.phone.sheetShown).toBe(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("shows the server's last sync after a reinstall, when the phone has no record of one", async () => {
    const { open } = await phone({ serverSyncedAgo: 3 * MINUTE });

    await open('/settings/apple-health');

    expect(await screen.findByText('3 min ago')).toBeOnTheScreen();
  });

  it("keeps the latest sync when the server's older answer arrives after it", async () => {
    let answer = (_lastSyncedAt: number) => {};

    const { sync, open } = await phone({
      syncStatus: () =>
        new Promise((resolve) => {
          answer = (lastSyncedAt) => resolve({ lastSyncedAt });
        }),
    });

    await sync.connect(ada, () => true);
    await open('/settings/apple-health');
    await screen.findByText('<1 min ago');
    await act(async () => answer(Date.now() - 3 * MINUTE));

    expect(screen.getByText('<1 min ago')).toBeOnTheScreen();
  });

  it('fades the first sync in over Never, and shows one that had already happened at once', async () => {
    const { sync, open } = await phone();

    answerWith('Sync');
    await open('/settings/apple-health');
    await screen.findByText('Never');
    await fireEvent.press(await connectButton());

    const first = (await screen.findByText('<1 min ago')).props;

    await screen.unmount();
    await sync.settled();
    await open('/settings/apple-health');

    const already = (await screen.findByText('<1 min ago')).props;

    expect(first.entering).toBeDefined();
    expect(already.entering).toBeUndefined();
  });

  it('offers nothing to connect or check on a phone without Apple Health', async () => {
    const { open } = await phone({ hasHealth: false });

    await open('/settings/apple-health');

    expect(screen.getByText('iPhone only')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Health/ })).toBeNull();
  });
});

describe('Connections on Settings', () => {
  it('says when Apple Health synced and opens its page', async () => {
    const { sync, open } = await phone({ syncedAgo: 8 * MINUTE });

    await sync.connect(ada, () => true);
    await sync.settled();
    await open('/settings');

    await fireEvent.press(
      await screen.findByRole('button', {
        name: 'Apple Health',
        value: { text: 'Synced 8 min ago' },
      }),
    );

    expect(screen).toHavePathname('/settings/apple-health');
  });

  it('says when Apple Health is not connected', async () => {
    const { open } = await phone();

    await open('/settings');

    expect(
      await screen.findByRole('button', { name: 'Apple Health', value: { text: 'Not connected' } }),
    ).toBeOnTheScreen();
  });

  it('says when Apple Health is connected but nothing has reached the server yet', async () => {
    const { sync, open } = await phone({ online: false });

    await sync.connect(ada, () => true);
    await sync.settled();
    await open('/settings');

    expect(
      await screen.findByRole('button', {
        name: 'Apple Health',
        value: { text: 'Not synced yet' },
      }),
    ).toBeOnTheScreen();
  });
});
