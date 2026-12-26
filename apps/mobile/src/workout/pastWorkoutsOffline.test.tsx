import { UserId } from '@compound/contracts';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import * as Reanimated from 'react-native-reanimated';

import RootLayout from '../../app/_layout.tsx';
import TabsLayout from '../../app/(tabs)/_layout.tsx';
import Train from '../../app/(tabs)/train.tsx';
import Finished from '../../app/train/workout-finished.tsx';
import PastWorkoutsScreen from '../../app/train/workouts.tsx';
import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { ARRIVE_DELAY_MS } from './trainSections/WorkoutDot.tsx';
import { Workout } from './workout.ts';
import { WorkoutStoreContext } from './WorkoutStoreContext.ts';
import { createWorkoutStore } from './workoutStore.ts';
import { openTestDatabase, temporaryWorkoutDatabase } from './workoutTestDatabase.ts';

const LONG_FLOW_MS = 30_000;

const person = UserId.parse('00000000-0000-4000-8000-000000000001');

const authClient: ShellAuthClient = {
  useSession: () => ({
    data: { user: { id: person, name: 'Test person', email: 'person@example.test' } },
    isPending: false,
  }),
  getCookie: async () => '',
  signOut: async () => {},
};

const routes = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/train': Train,
  'train/workout-finished': Finished,
  'train/workouts': PastWorkoutsScreen,
};

function pushups(times: { startedAt: number; finishedAt: number | null }) {
  return Workout.parse({
    id: '00000000-0000-4000-8000-000000000003',
    ...times,
    exercises: [
      {
        id: '00000000-0000-4000-8000-000000000004',
        exerciseId: 'Pushups',
        sets: [
          {
            id: '00000000-0000-4000-8000-000000000005',
            reps: '8',
            weight: '10',
            unit: 'kg',
            done: true,
          },
        ],
      },
    ],
  });
}

let network: jest.SpiedFunction<typeof globalThis.fetch>;

beforeEach(() => {
  network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));
});

afterEach(() => {
  network.mockRestore();
});

it(
  'shows a workout finished offline on This week and on the calendar while its upload is still waiting',
  async () => {
    const { db, native } = openTestDatabase();

    try {
      await migrateLocalDatabase(db);
      const store = createWorkoutStore(db, person);

      await store.save(pushups({ startedAt: Date.now(), finishedAt: null }));
      const open = async () => store;

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={open}>{children}</WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      const app = await renderRouter(routes, { initialUrl: '/train', wrapper: Wrapper });

      await fireEvent.press(await screen.findByRole('button', { name: 'Finish' }));
      await screen.findByLabelText('Sets done: 1');
      await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

      expect(
        await screen.findByRole('button', { name: /day, 1 exercise, Under 1 min$/ }),
      ).toBeOnTheScreen();
      expect(native.prepare('SELECT item_id FROM sync_outbox').all()).toEqual([
        { item_id: '00000000-0000-4000-8000-000000000003' },
      ]);

      await fireEvent.press(screen.getByRole('button', { name: 'See all workouts' }));
      await waitFor(() => expect(screen).toHavePathname('/train/workouts'));
      expect(screen.getByText('1 workout')).toBeOnTheScreen();
      await fireEvent.press(await screen.findByRole('button', { name: /M, Under 1 min, 1 set/ }));
      expect(screen.getByLabelText('Pushups, set 1, 10 kg for 8 reps')).toBeOnTheScreen();
      await app.unmount();
    } finally {
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  "brings today's dot in only once Done has gone back to Train",
  async () => {
    const { db, native } = openTestDatabase();
    // Router tests get Reanimated's mock, which ends every animation at once, so this counts the dot's own delay instead.
    const delay = jest.spyOn(Reanimated, 'withDelay');
    const arrivals = () => delay.mock.calls.filter(([ms]) => ms === ARRIVE_DELAY_MS).length;

    try {
      await migrateLocalDatabase(db);
      const store = createWorkoutStore(db, person);

      await store.save(pushups({ startedAt: Date.now(), finishedAt: null }));
      const open = async () => store;

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={open}>{children}</WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      const app = await renderRouter(routes, { initialUrl: '/train', wrapper: Wrapper });

      await fireEvent.press(await screen.findByRole('button', { name: 'Finish' }));
      await screen.findByLabelText('Sets done: 1');
      expect(arrivals()).toBe(0);

      await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
      await screen.findByTestId(/^dot-/);
      expect(arrivals()).toBe(1);

      // Coming back to Train later is not another arrival.
      await fireEvent.press(screen.getByRole('button', { name: 'See all workouts' }));
      await waitFor(() => expect(screen).toHavePathname('/train/workouts'));
      await act(() => router.back());
      await waitFor(() => expect(screen).toHavePathname('/train'));
      expect(arrivals()).toBe(1);
      await app.unmount();
    } finally {
      delay.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  "offers a retry on the calendar when the phone's database can't be opened, and shows the workouts once it can",
  async () => {
    const { db, native } = openTestDatabase();

    try {
      await migrateLocalDatabase(db);
      const store = createWorkoutStore(db, person);
      const startedAt = new Date(2024, 2, 15, 18).getTime();
      let locked = true;

      await store.save(pushups({ startedAt, finishedAt: startedAt + 45 * 60_000 }));

      const open = async () => {
        if (locked) {
          throw new Error('database is locked');
        }

        return store;
      };

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={open}>{children}</WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      const app = await renderRouter(routes, {
        initialUrl: '/train/workouts?day=2024-03-15',
        wrapper: Wrapper,
      });

      const retry = await screen.findByRole('button', {
        name: 'Could not open past workouts. Retry',
      });

      locked = false;
      await fireEvent.press(retry);
      expect(await screen.findByText('1 workout')).toBeOnTheScreen();
      await app.unmount();
    } finally {
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'opens the calendar on a saved day after a restart with no connection, in the saved display unit',
  async () => {
    const disk = temporaryWorkoutDatabase();
    let opened = disk.open();

    try {
      await migrateLocalDatabase(opened.db);
      const before = createWorkoutStore(opened.db, person);
      const startedAt = new Date(2024, 2, 15, 18).getTime();

      await before.save(pushups({ startedAt, finishedAt: startedAt + 45 * 60_000 }));
      await before.saveUnit('lb');
      opened.native.close();
      opened = disk.open();

      const open = async () => createWorkoutStore(opened.db, person);

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={open}>{children}</WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      const app = await renderRouter(routes, {
        initialUrl: '/train/workouts?day=2024-03-15',
        wrapper: Wrapper,
      });

      expect(await screen.findByText('1 workout')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: '15 March, 1 workout' })).toBeSelected();
      expect(await screen.findByLabelText('Workouts on Friday, 15 March 2024')).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: /^6:00 PM/ }));
      expect(screen.getByLabelText('Pushups, set 1, 22 lb for 8 reps')).toBeOnTheScreen();
      await app.unmount();
    } finally {
      opened.native.close();
      disk.remove();
    }
  },
  LONG_FLOW_MS,
);
