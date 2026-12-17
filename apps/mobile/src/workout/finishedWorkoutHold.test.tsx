import { UserId } from '@compound/contracts';
import { router, useNavigation } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import type { ReactNode } from 'react';

import RootLayout from '../../app/_layout.tsx';
import TabsLayout from '../../app/(tabs)/_layout.tsx';
import Today from '../../app/(tabs)/index.tsx';
import Train from '../../app/(tabs)/train.tsx';
import WorkoutFinished from '../../app/train/workout-finished.tsx';
import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { releaseFinishedWorkoutHold } from './finishedWorkoutHold.ts';
import { WorkoutStoreContext } from './WorkoutStoreContext.ts';
import { createWorkoutStore } from './workoutStore.ts';
import { openTestDatabase } from './workoutTestDatabase.ts';

const LONG_FLOW_MS = 30_000;

type TransitionEndListener = (event: { data: { closing: boolean } }) => void;

type NavigationWithListener = {
  addListener: (event: string, listener: TransitionEndListener) => () => void;
};

const person = UserId.parse('00000000-0000-4000-8000-000000000001');

const authClient: ShellAuthClient = {
  useSession: () => ({
    data: { user: { id: person, name: 'Test person', email: 'person@example.test' } },
    isPending: false,
  }),
  getCookie: async () => '',
  signOut: async () => {},
};

afterEach(() => {
  releaseFinishedWorkoutHold();
  jest.restoreAllMocks();
});

it(
  'keeps the active workout frozen on Train until workout-finished ends its push transition, then reveals NoActiveWorkout invisibly',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'));
    const transitionListeners = new Set<TransitionEndListener>();
    const spiedNavs = new WeakSet<NavigationWithListener>();

    function FinishedWithProbe() {
      const navigation = useNavigation<NavigationWithListener>();

      if (!spiedNavs.has(navigation)) {
        spiedNavs.add(navigation);
        const original = navigation.addListener.bind(navigation);

        jest.spyOn(navigation, 'addListener').mockImplementation((event, listener) => {
          if (event === 'transitionEnd') {
            transitionListeners.add(listener);
          }

          const unsubscribe = original(event, listener);

          return () => {
            transitionListeners.delete(listener);
            unsubscribe();
          };
        });
      }

      return <WorkoutFinished />;
    }

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const store = createWorkoutStore(db, person);

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => store}>{children}</WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/index': Today,
          '(tabs)/train': Train,
          'train/workout-finished': FinishedWithProbe,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await fireEvent.press(await screen.findByRole('button', { name: 'Start workout' }));
      await screen.findByRole('button', { name: 'Finish' });

      await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
      await waitFor(() => expect(screen).toHavePathname('/train/workout-finished'));
      await screen.findByRole('header', { name: 'Workout done' });

      expect(await store.active()).toBeNull();
      expect(
        screen.queryByRole('button', { name: 'Start workout', includeHiddenElements: true }),
      ).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Finish', includeHiddenElements: true }),
      ).toBeDisabled();
      expect(transitionListeners.size).toBeGreaterThan(0);

      await act(async () => {
        for (const listener of transitionListeners) {
          listener({ data: { closing: true } });
        }
      });
      expect(
        screen.queryByRole('button', { name: 'Start workout', includeHiddenElements: true }),
      ).toBeNull();

      await act(async () => {
        for (const listener of transitionListeners) {
          listener({ data: { closing: false } });
        }
      });
      expect(
        screen.getByRole('button', { name: 'Start workout', includeHiddenElements: true }),
      ).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: 'Finish', includeHiddenElements: true }),
      ).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen).toHavePathname('/train'));
      expect(screen.getByRole('button', { name: 'Start workout' })).toBeTruthy();
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'releases the hold when returning via hardware back even if transitionEnd never fires, and releases immediately when finish fails',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'));
    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const store = createWorkoutStore(db, person);
      let failNextSave = false;

      const flakyStore = {
        ...store,
        save: async (workout: Parameters<typeof store.save>[0]) => {
          if (failNextSave) {
            failNextSave = false;
            throw new Error('Disk full');
          }

          return store.save(workout);
        },
      };

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => flakyStore}>{children}</WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/index': Today,
          '(tabs)/train': Train,
          'train/workout-finished': WorkoutFinished,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await fireEvent.press(await screen.findByRole('button', { name: 'Start workout' }));
      await screen.findByRole('button', { name: 'Finish' });

      failNextSave = true;
      await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
      await screen.findByRole('button', { name: 'Save failed. Retry' });
      expect(screen).toHavePathname('/train');
      expect(screen.getByRole('button', { name: 'Finish' })).not.toBeDisabled();

      await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
      await waitFor(() => expect(screen).toHavePathname('/train/workout-finished'));
      expect(
        screen.queryByRole('button', { name: 'Start workout', includeHiddenElements: true }),
      ).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Finish', includeHiddenElements: true }),
      ).toBeDisabled();

      await act(async () => {
        router.back();
      });
      await waitFor(() => expect(screen).toHavePathname('/train'));
      expect(await screen.findByRole('button', { name: 'Start workout' })).toBeTruthy();
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);
