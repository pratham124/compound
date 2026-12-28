import { UserId } from '@compound/contracts';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import type { ReactNode } from 'react';

import RootLayout from '../../app/_layout.tsx';
import TabsLayout from '../../app/(tabs)/_layout.tsx';
import Train from '../../app/(tabs)/train.tsx';
import ExerciseInfo from '../../app/exercises/[id].tsx';
import RoutineScreen from '../../app/train/routine.tsx';
import RoutineDay from '../../app/train/routine-day.tsx';
import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { WorkoutStoreContext } from '../workout/WorkoutStoreContext.ts';
import { Workout } from '../workout/workout.ts';
import { createWorkoutStore } from '../workout/workoutStore.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { Routine } from './routine.ts';
import { RoutineStoreContext } from './RoutineStoreContext.ts';
import { createRoutineStore } from './routineStore.ts';

const LONG_FLOW_MS = 30_000;

void globalThis.fetch;

const person = UserId.parse('00000000-0000-4000-8000-000000000001');

const authClient: ShellAuthClient = {
  useSession: () => ({
    data: { user: { id: person, name: 'Test person', email: 'person@example.test' } },
    isPending: false,
  }),
  getCookie: async () => '',
  signOut: async () => {},
};

const upperLower = Routine.parse({
  id: '00000000-0000-7000-8000-000000000001',
  name: 'Upper/lower',
  days: [
    {
      id: '00000000-0000-7000-8000-000000000002',
      name: 'Upper',
      exercises: [
        { id: '00000000-0000-7000-8000-000000000003', exerciseId: 'Pullups', sets: 3, reps: 8 },
      ],
    },
    {
      id: '00000000-0000-7000-8000-000000000004',
      name: 'Lower',
      exercises: [
        {
          id: '00000000-0000-7000-8000-000000000005',
          exerciseId: 'Barbell_Squat',
          sets: 2,
          reps: 5,
        },
        { id: '00000000-0000-7000-8000-000000000006', exerciseId: 'Pushups', sets: 1, reps: 20 },
      ],
    },
  ],
});

it(
  "starts a day from its routine with no connection, and the logger opens with that day's exercises and target reps",
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      await createRoutineStore(db, person).save(upperLower);
      const workouts = createWorkoutStore(db, person);

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => workouts}>
              <RoutineStoreContext value={async (id) => createRoutineStore(db, UserId.parse(id))}>
                {children}
              </RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/routine': RoutineScreen,
          'train/routine-day': RoutineDay,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await fireEvent.press(
        await screen.findByRole('button', {
          name: 'Upper/lower, active routine, Upper next, 2 days',
        }),
      );
      await fireEvent.press(await screen.findByRole('button', { name: 'Lower, 2 exercises' }));
      await screen.findByLabelText('Barbell Squat, 2 sets of 5 reps');
      await fireEvent.press(screen.getByRole('button', { name: 'Start Lower' }));
      await waitFor(() => expect(screen).toHavePathname('/train'));

      await screen.findByRole('button', { name: 'Add exercise' });
      expect(screen.getAllByLabelText(/^Set \d+ reps$/).map((field) => field.props.value)).toEqual([
        '5',
        '5',
        '20',
      ]);
      expect(
        screen.getAllByRole('checkbox').every((check) => !check.props.accessibilityState?.checked),
      ).toBe(true);
      expect(
        (await workouts.active())?.exercises.map((exercise) => [
          exercise.exerciseId,
          exercise.sets.length,
        ]),
      ).toEqual([
        ['Barbell_Squat', 2],
        ['Pushups', 1],
      ]);
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'blocks starting a day while workouts are opening or a workout is already active',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));

    const inProgress = Workout.parse({
      id: '01930000-0000-7000-8000-000000000099',
      startedAt: 1000,
      finishedAt: null,
      exercises: [],
    });

    let releaseWorkouts: () => void = () => {};

    const gate = new Promise<void>((resolve) => {
      releaseWorkouts = resolve;
    });

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      await createRoutineStore(db, person).save(upperLower);
      const workouts = createWorkoutStore(db, person);

      await workouts.save(inProgress);

      const openWorkouts = async () => {
        await gate;

        return workouts;
      };

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={openWorkouts}>
              <RoutineStoreContext value={async (id) => createRoutineStore(db, UserId.parse(id))}>
                {children}
              </RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      const lower = upperLower.days[1];

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/routine-day': RoutineDay,
        },
        {
          initialUrl: `/train/routine-day?routine=${upperLower.id}&day=${lower?.id ?? ''}`,
          wrapper: Wrapper,
        },
      );

      await screen.findByText('Opening workouts…');
      expect(screen.getByRole('button', { name: 'Start Lower' })).toBeDisabled();

      releaseWorkouts();
      await screen.findByText('Finish the workout in progress first.');
      expect(screen.getByRole('button', { name: 'Start Lower' })).toBeDisabled();
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'stays on the day page when starting a day fails to save, and starts that same day on retry',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));
    let failSave = true;
    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      await createRoutineStore(db, person).save(upperLower);
      const backing = createWorkoutStore(db, person);

      const flakyWorkouts = {
        ...backing,
        save: async (workout: Workout) => {
          if (failSave) {
            throw new Error('disk full');
          }

          await backing.save(workout);
        },
      };

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => flakyWorkouts}>
              <RoutineStoreContext value={async (id) => createRoutineStore(db, UserId.parse(id))}>
                {children}
              </RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      const lower = upperLower.days[1];

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/routine-day': RoutineDay,
        },
        {
          initialUrl: `/train/routine-day?routine=${upperLower.id}&day=${lower?.id ?? ''}`,
          wrapper: Wrapper,
        },
      );

      const startButton = await screen.findByRole('button', { name: 'Start Lower' });

      await waitFor(() => expect(startButton).not.toBeDisabled());
      await fireEvent.press(startButton);

      await screen.findByText('Could not start the workout. Try again.');
      expect(screen).toHavePathname('/train/routine-day');
      expect(await backing.active()).toBeNull();

      failSave = false;
      await fireEvent.press(screen.getByRole('button', { name: 'Start Lower' }));
      await waitFor(() => expect(screen).toHavePathname('/train'));
      expect(
        (await backing.active())?.exercises.map((exercise) => [
          exercise.exerciseId,
          exercise.sets.length,
        ]),
      ).toEqual([
        ['Barbell_Squat', 2],
        ['Pushups', 1],
      ]);
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'starts a routine day using the saved lb display unit on every created set',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));
    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      await createRoutineStore(db, person).save(upperLower);
      const workouts = createWorkoutStore(db, person);

      await workouts.saveUnit('lb');

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => workouts}>
              <RoutineStoreContext value={async (id) => createRoutineStore(db, UserId.parse(id))}>
                {children}
              </RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      const lower = upperLower.days[1];

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/routine-day': RoutineDay,
        },
        {
          initialUrl: `/train/routine-day?routine=${upperLower.id}&day=${lower?.id ?? ''}`,
          wrapper: Wrapper,
        },
      );

      const startButton = await screen.findByRole('button', { name: 'Start Lower' });

      await waitFor(() => expect(startButton).not.toBeDisabled());
      await fireEvent.press(startButton);
      await waitFor(() => expect(screen).toHavePathname('/train'));

      const active = await workouts.active();

      expect(active?.exercises.flatMap((exercise) => exercise.sets.map((set) => set.unit))).toEqual(
        ['lb', 'lb', 'lb'],
      );
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'renders nothing while routines are loading and shows Routine not found once ready for unknown routine or day params',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));
    let releaseRoutines: () => void = () => {};

    let gate = new Promise<void>((resolve) => {
      releaseRoutines = resolve;
    });

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      await createRoutineStore(db, person).save(upperLower);
      const workouts = createWorkoutStore(db, person);

      const openRoutines = async (id: string) => {
        await gate;

        return createRoutineStore(db, UserId.parse(id));
      };

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => workouts}>
              <RoutineStoreContext value={openRoutines}>{children}</RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/routine': RoutineScreen,
          'train/routine-day': RoutineDay,
        },
        { initialUrl: '/train/routine?id=00000000-0000-7000-8000-000000000999', wrapper: Wrapper },
      );

      expect(screen.queryByRole('header', { name: 'Routine not found' })).toBeNull();
      releaseRoutines();
      await screen.findByRole('header', { name: 'Routine not found' });
      await app.unmount();

      gate = new Promise<void>((resolve) => {
        releaseRoutines = resolve;
      });
      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/routine': RoutineScreen,
          'train/routine-day': RoutineDay,
        },
        {
          initialUrl: `/train/routine-day?routine=${upperLower.id}&day=00000000-0000-7000-8000-000000000999`,
          wrapper: Wrapper,
        },
      );

      expect(screen.queryByRole('header', { name: 'Routine not found' })).toBeNull();
      releaseRoutines();
      await screen.findByRole('header', { name: 'Routine not found' });
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'opens exercise details from the routine day page and leaves unknown exercises non-tappable',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));

    const withUnknown = Routine.parse({
      id: '00000000-0000-7000-8000-000000000011',
      name: 'Mixed',
      days: [
        {
          id: '00000000-0000-7000-8000-000000000012',
          name: 'Day 1',
          exercises: [
            {
              id: '00000000-0000-7000-8000-000000000013',
              exerciseId: 'Barbell_Squat',
              sets: 3,
              reps: 5,
            },
            {
              id: '00000000-0000-7000-8000-000000000014',
              exerciseId: 'Removed_Exercise',
              sets: 2,
              reps: 10,
            },
          ],
        },
      ],
    });

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      await createRoutineStore(db, person).save(withUnknown);
      const workouts = createWorkoutStore(db, person);

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => workouts}>
              <RoutineStoreContext value={async (id) => createRoutineStore(db, UserId.parse(id))}>
                {children}
              </RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      const day = withUnknown.days[0];

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/routine-day': RoutineDay,
          'exercises/[id]': ExerciseInfo,
        },
        {
          initialUrl: `/train/routine-day?routine=${withUnknown.id}&day=${day?.id ?? ''}`,
          wrapper: Wrapper,
        },
      );

      const squat = await screen.findByRole('button', { name: 'Barbell Squat, 3 sets of 5 reps' });

      expect(
        screen.queryByRole('button', { name: 'Exercise unavailable, 2 sets of 10 reps' }),
      ).toBeNull();
      expect(screen.getByLabelText('Exercise unavailable, 2 sets of 10 reps')).toBeOnTheScreen();

      await fireEvent.press(squat);
      await waitFor(() =>
        expect(screen).toHavePathnameWithParams('/exercises/Barbell_Squat?from=routine-day'),
      );
      await screen.findByRole('header', { name: 'How to do it' });

      await act(() => router.back());
      await waitFor(() => expect(screen).toHavePathname('/train/routine-day'));
      expect(screen.getByRole('button', { name: 'Start Day 1' })).toBeOnTheScreen();
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);
