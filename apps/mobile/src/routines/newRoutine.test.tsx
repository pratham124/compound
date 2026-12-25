import { UserId } from '@compound/contracts';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { Alert, Text } from 'react-native';

import RootLayout from '../../app/_layout.tsx';
import TabsLayout from '../../app/(tabs)/_layout.tsx';
import Train from '../../app/(tabs)/train.tsx';
import NewRoutine from '../../app/train/new-routine.tsx';
import RoutineScreen from '../../app/train/routine.tsx';
import RoutineExercise from '../../app/train/routine-exercise.tsx';
import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { WorkoutStoreContext } from '../workout/WorkoutStoreContext.ts';
import { createWorkoutStore } from '../workout/workoutStore.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { Routine } from './routine.ts';
import { RoutineStoreContext } from './RoutineStoreContext.ts';
import { useRoutines } from './RoutinesProvider.tsx';
import { createRoutineStore } from './routineStore.ts';

// Each step waits on the router and the database, and the suite runs beside the server's in CI.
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

it(
  'builds a two-day routine with targets from Train, with no connection and the chat button hidden, and keeps it in the phone database',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const routines = createRoutineStore(db, person);

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => createWorkoutStore(db, person)}>
              <RoutineStoreContext value={async () => routines}>{children}</RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/new-routine': NewRoutine,
          'train/routine-exercise': RoutineExercise,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await screen.findByRole('header', { name: 'No routines yet' });
      await screen.findByRole('button', { name: 'Ask Compound' });
      await fireEvent.press(
        within(screen.getByLabelText('Next day')).getByRole('button', { name: 'Make a routine' }),
      );
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      expect(screen.queryByRole('button', { name: 'Ask Compound' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
      expect(screen.getByLabelText('Routine name')).toHaveProp('returnKeyType', 'next');
      await fireEvent.changeText(screen.getByLabelText('Routine name'), 'Push pull');
      await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
      await fireEvent.changeText(screen.getByLabelText('Day 1 name'), 'Push');

      await fireEvent.press(screen.getByRole('button', { name: 'Add an exercise' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine-exercise'));
      expect(screen.queryByRole('button', { name: 'Ask Compound' })).toBeNull();
      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'barbell squat');
      await fireEvent.press(screen.getByRole('button', { name: 'Barbell Squat, Barbell' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));

      await fireEvent.press(screen.getByRole('button', { name: '5 sets' }));
      await fireEvent(
        screen.getByRole('adjustable', { name: 'Barbell Squat reps' }),
        'accessibilityAction',
        { nativeEvent: { actionName: 'decrement' } },
      );

      await fireEvent.press(screen.getByRole('button', { name: 'Add a day' }));
      expect(screen.getByRole('tab', { name: 'Day 2' })).toBeSelected();
      await fireEvent.changeText(screen.getByLabelText('Day 2 name'), 'Pull');
      await fireEvent.press(screen.getByRole('button', { name: 'Add an exercise' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine-exercise'));
      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'pullups');
      await fireEvent.press(screen.getByRole('button', { name: 'Pullups, Body only' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));

      await fireEvent.press(screen.getByRole('button', { name: 'Save routine' }));
      await waitFor(() => expect(screen).toHavePathname('/train'));
      await screen.findByLabelText('Push pull, 2 days');
      expect(screen.queryByRole('header', { name: 'No routines yet' })).toBeNull();

      const [saved] = await routines.list();

      expect(saved).toMatchObject({
        name: 'Push pull',
        days: [
          { name: 'Push', exercises: [{ exerciseId: 'Barbell_Squat', sets: 5, reps: 9 }] },
          { name: 'Pull', exercises: [{ exerciseId: 'Pullups', sets: 3, reps: 10 }] },
        ],
      });
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'stays on New routine with the draft intact when saving fails, and succeeds on retry',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));
    let failSave = true;
    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const backing = createRoutineStore(db, person);

      const flakyStore = {
        list: () => backing.list(),
        save: async (routine: Routine) => {
          if (failSave) {
            throw new Error('disk full');
          }

          await backing.save(routine);
        },
      };

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => createWorkoutStore(db, person)}>
              <RoutineStoreContext value={async () => flakyStore}>{children}</RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/new-routine': NewRoutine,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await fireEvent.press(
        within(await screen.findByLabelText('Next day')).getByRole('button', {
          name: 'Make a routine',
        }),
      );
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      await fireEvent.changeText(screen.getByLabelText('Routine name'), 'Upper lower');
      await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

      await screen.findByText('Could not save the routine. Try again.');
      expect(screen).toHavePathname('/train/new-routine');
      expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled();
      await fireEvent.press(screen.getByRole('button', { name: 'Back to the name' }));
      expect(screen.getByLabelText('Routine name').props.value).toBe('Upper lower');
      await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
      expect(await backing.list()).toEqual([]);

      failSave = false;
      await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen).toHavePathname('/train'));
      await screen.findByLabelText('Upper lower, 1 day');
      expect((await backing.list()).map((routine) => routine.name)).toEqual(['Upper lower']);
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'ignores Close, Rename and a swipe down while the save is in flight, then leaves once with no discard prompt',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));
    const alerts: Parameters<typeof Alert.alert>[0][] = [];

    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((title) => {
      alerts.push(title);
    });

    const existing = Routine.parse({
      id: '01930000-0000-7000-8000-000000000021',
      name: 'Push pull',
      days: [
        {
          id: '01930000-0000-7000-8000-000000000022',
          name: 'Push',
          exercises: [
            {
              id: '01930000-0000-7000-8000-000000000023',
              exerciseId: 'Barbell_Squat',
              sets: 3,
              reps: 8,
            },
          ],
        },
      ],
    });

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const backing = createRoutineStore(db, person);

      await backing.save(existing);

      let finishSave: () => void = () => {};
      let saveStarted = false;

      const slowStore = {
        list: () => backing.list(),
        save: async (routine: Routine) => {
          saveStarted = true;
          await new Promise<void>((resolve) => {
            finishSave = resolve;
          });
          await backing.save(routine);
        },
      };

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => createWorkoutStore(db, person)}>
              <RoutineStoreContext value={async () => slowStore}>{children}</RoutineStoreContext>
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
          'train/new-routine': NewRoutine,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await fireEvent.press(await screen.findByRole('button', { name: 'Push pull, 1 day' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      await fireEvent.press(await screen.findByRole('button', { name: 'Edit routine' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      await fireEvent.changeText(await screen.findByLabelText('Day 1 name'), 'Chest');
      await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(saveStarted).toBe(true));

      await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Rename routine' }));
      await act(async () => {
        router.back();
      });
      expect(alerts).toEqual([]);
      expect(screen).toHavePathname('/train/new-routine');
      expect(screen.queryByLabelText('Routine name')).toBeNull();

      await act(async () => {
        finishSave();
      });
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      expect(alerts).toEqual([]);
      expect((await backing.list())[0]?.days[0]?.name).toBe('Chest');
    } finally {
      await app?.unmount();
      alertSpy.mockRestore();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'does not go back a second time when the screen was already closed before the save finished',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));

    const existing = Routine.parse({
      id: '01930000-0000-7000-8000-000000000031',
      name: 'Push pull',
      days: [
        {
          id: '01930000-0000-7000-8000-000000000032',
          name: 'Push',
          exercises: [],
        },
      ],
    });

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const backing = createRoutineStore(db, person);

      await backing.save(existing);

      let finishSave: () => void = () => {};
      let saveStarted = false;

      const slowStore = {
        list: () => backing.list(),
        save: async (routine: Routine) => {
          saveStarted = true;
          await new Promise<void>((resolve) => {
            finishSave = resolve;
          });
          await backing.save(routine);
        },
      };

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => createWorkoutStore(db, person)}>
              <RoutineStoreContext value={async () => slowStore}>{children}</RoutineStoreContext>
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
          'train/new-routine': NewRoutine,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await fireEvent.press(await screen.findByRole('button', { name: 'Push pull, 1 day' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      await fireEvent.press(await screen.findByRole('button', { name: 'Edit routine' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      await fireEvent.press(await screen.findByRole('button', { name: 'Save' }));
      await waitFor(() => expect(saveStarted).toBe(true));

      await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
      expect(screen).toHavePathname('/train/new-routine');

      await act(async () => {
        router.replace('/train');
      });
      await waitFor(() => expect(screen).toHavePathname('/train'));
      await act(async () => {
        finishSave();
      });
      expect(screen).toHavePathname('/train');
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'edits a saved routine as an edit sheet: ✕ and Save, Rename routine and back to the days, a guarded swipe, and no duplicate',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));

    const alerts: {
      title: Parameters<typeof Alert.alert>[0];
      buttons: Parameters<typeof Alert.alert>[2];
    }[] = [];

    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((title, _message, buttons) => {
      alerts.push({ title, buttons });
    });

    const existing = Routine.parse({
      id: '01930000-0000-7000-8000-000000000001',
      name: 'Push pull',
      days: [
        {
          id: '01930000-0000-7000-8000-000000000002',
          name: 'Push',
          exercises: [
            {
              id: '01930000-0000-7000-8000-000000000003',
              exerciseId: 'Barbell_Squat',
              sets: 3,
              reps: 8,
            },
            {
              id: '01930000-0000-7000-8000-000000000004',
              exerciseId: 'Pushups',
              sets: 2,
              reps: 20,
            },
          ],
        },
      ],
    });

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const routines = createRoutineStore(db, person);

      await routines.save(existing);

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => createWorkoutStore(db, person)}>
              <RoutineStoreContext value={async () => routines}>{children}</RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      function RoutineWithDraftProbe() {
        const { draft } = useRoutines();

        return (
          <>
            <Text>{draft === null ? 'Draft: none' : `Draft: ${draft.id}`}</Text>
            <RoutineScreen />
          </>
        );
      }

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/routine': RoutineWithDraftProbe,
          'train/new-routine': NewRoutine,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await fireEvent.press(await screen.findByRole('button', { name: 'Push pull, 1 day' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      await screen.findByRole('header', { name: 'Push pull' });
      await fireEvent.press(screen.getByRole('button', { name: 'Add a day' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      expect(await screen.findByRole('tab', { name: 'Day 2' })).toBeSelected();
      expect(screen.getByLabelText('Day 2 name')).toBeTruthy();
      expect(screen.queryByLabelText('Step 2 of 2')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Back to the name' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Rename routine' })).toBeTruthy();

      await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      expect(screen.getByText('Draft: none')).toBeTruthy();
      expect(alerts).toEqual([]);
      expect((await routines.list())[0]?.days).toHaveLength(1);

      await fireEvent.press(screen.getByRole('button', { name: 'Edit routine' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      expect(await screen.findByRole('button', { name: 'Close' })).toBeTruthy();
      expect(screen.queryByLabelText('Routine name')).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: 'Rename routine' }));
      expect(screen.queryByLabelText('Step 1 of 2')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
      await fireEvent.changeText(screen.getByLabelText('Routine name'), 'Push focus');
      await fireEvent.press(screen.getByRole('button', { name: 'Back to the days' }));
      expect(screen.getByLabelText('Day 1 name').props.value).toBe('Push');
      expect(screen.getByRole('button', { name: 'Rename routine' })).toHaveAccessibilityValue({
        text: 'Push focus',
      });
      await fireEvent.press(screen.getByRole('button', { name: 'Rename routine' }));
      expect(screen.getByLabelText('Routine name').props.value).toBe('Push focus');
      await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

      const squat = screen.getByLabelText('Barbell Squat, 3 sets of 8 reps');

      await fireEvent(squat, 'accessibilityAction', { nativeEvent: { actionName: 'remove' } });
      await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      await screen.findByRole('header', { name: 'Push focus' });
      expect(alerts).toEqual([]);

      const stored = await routines.list();

      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({
        name: 'Push focus',
        days: [{ name: 'Push', exercises: [{ exerciseId: 'Pushups' }] }],
      });

      await fireEvent.press(screen.getByRole('button', { name: 'Edit routine' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      await fireEvent.changeText(await screen.findByLabelText('Day 1 name'), 'Chest');
      await act(async () => {
        router.back();
      });
      expect(alerts.map(({ title }) => title)).toEqual(['Discard changes?']);
      expect(screen).toHavePathname('/train/new-routine');

      const keep = alerts[0]?.buttons?.find((button) => button.text === 'Keep editing');

      await act(async () => {
        keep?.onPress?.();
      });
      expect(screen).toHavePathname('/train/new-routine');
      expect(screen.getByLabelText('Day 1 name').props.value).toBe('Chest');

      await act(async () => {
        router.back();
      });
      expect(alerts).toHaveLength(2);
      await act(async () => {
        alerts[1]?.buttons?.find((button) => button.text === 'Discard')?.onPress?.();
      });
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      expect(screen.getByText('Draft: none')).toBeTruthy();
      expect((await routines.list())[0]?.days[0]?.name).toBe('Push');

      await fireEvent.press(screen.getByRole('button', { name: 'Add a day' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      await fireEvent.press(await screen.findByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      expect(screen.getByText('Draft: none')).toBeTruthy();

      await act(async () => {
        router.back();
      });
      await waitFor(() => expect(screen).toHavePathname('/train'));
      await screen.findByRole('button', { name: 'Push focus, 1 day' });
      expect(screen.queryByRole('button', { name: 'Push pull, 1 day' })).toBeNull();
      expect(screen.getAllByRole('button', { name: /Push focus, 1 day/ })).toHaveLength(1);

      await act(async () => {
        router.push('/train/new-routine');
      });
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      await screen.findByRole('header', { name: 'What do you want to call it?' });
      expect(screen.getByLabelText('Routine name').props.value).toBe('');
    } finally {
      await app?.unmount();
      alertSpy.mockRestore();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'ignores selecting an exercise when RoutineExerciseScreen receives an invalid day param without throwing',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));
    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const routines = createRoutineStore(db, person);

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => createWorkoutStore(db, person)}>
              <RoutineStoreContext value={async () => routines}>{children}</RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/new-routine': NewRoutine,
          'train/routine-exercise': RoutineExercise,
        },
        { initialUrl: '/train/new-routine', wrapper: Wrapper },
      );

      await screen.findByLabelText('Routine name');
      await act(async () => {
        router.push('/train/routine-exercise?day=not-a-uuid');
      });
      await waitFor(() => expect(screen).toHavePathname('/train/routine-exercise'));

      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'pullups');
      await fireEvent.press(screen.getByRole('button', { name: 'Pullups, Body only' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      expect(screen.queryByRole('button', { name: /Pullups/ })).toBeNull();
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'confirms Close only when dirty, marks exercises already in the day as In day, and offers Remove day only with multiple days',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));

    const alerts: {
      title: Parameters<typeof Alert.alert>[0];
      buttons: Parameters<typeof Alert.alert>[2];
    }[] = [];

    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((title, _message, buttons) => {
      alerts.push({ title, buttons });
    });

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const routines = createRoutineStore(db, person);

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => createWorkoutStore(db, person)}>
              <RoutineStoreContext value={async () => routines}>{children}</RoutineStoreContext>
            </WorkoutStoreContext>
          </AuthClientContext>
        );
      }

      app = await renderRouter(
        {
          _layout: RootLayout,
          '(tabs)/_layout': TabsLayout,
          '(tabs)/train': Train,
          'train/new-routine': NewRoutine,
          'train/routine-exercise': RoutineExercise,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await fireEvent.press(
        within(await screen.findByLabelText('Next day')).getByRole('button', {
          name: 'Make a routine',
        }),
      );
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen).toHavePathname('/train'));
      expect(alerts).toEqual([]);

      await fireEvent.press(
        within(screen.getByLabelText('Next day')).getByRole('button', { name: 'Make a routine' }),
      );
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      await fireEvent.changeText(screen.getByLabelText('Routine name'), 'Upper lower');
      await fireEvent.press(screen.getByRole('button', { name: 'Next' }));

      await fireEvent.press(screen.getByRole('button', { name: 'Add an exercise' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine-exercise'));
      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'barbell squat');
      await fireEvent.press(screen.getByRole('button', { name: 'Barbell Squat, Barbell' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));

      await fireEvent.press(screen.getByRole('button', { name: 'Add an exercise' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine-exercise'));
      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'barbell squat');
      const inDayRow = screen.getByRole('button', { name: 'Barbell Squat, Barbell, in day' });

      expect(inDayRow).toBeDisabled();
      expect(screen.getByText('Barbell · In day')).toBeOnTheScreen();
      await fireEvent.press(inDayRow);
      expect(screen).toHavePathname('/train/routine-exercise');
      await act(async () => {
        router.back();
      });
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));

      const dayActions = (name: string) =>
        screen
          .getByRole('tab', { name })
          .props.accessibilityActions.map((action: { name: string }) => action.name);

      expect(dayActions('Day 1')).toEqual([]);
      await fireEvent.press(screen.getByRole('button', { name: 'Add a day' }));
      expect(dayActions('Day 2')).toEqual(['move-left', 'remove']);
      await fireEvent(screen.getByRole('tab', { name: 'Day 2' }), 'accessibilityAction', {
        nativeEvent: { actionName: 'remove' },
      });
      expect(screen.queryByRole('tab', { name: 'Day 2' })).toBeNull();
      expect(dayActions('Day 1')).toEqual([]);

      await fireEvent.press(screen.getByRole('button', { name: 'Back to the name' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
      expect(alerts).toHaveLength(1);
      expect(alerts[0]?.title).toBe('Discard changes?');
      expect(screen).toHavePathname('/train/new-routine');

      const keepButton = alerts[0]?.buttons?.find((button) => button.text === 'Keep editing');
      const discardButton = alerts[0]?.buttons?.find((button) => button.text === 'Discard');

      expect(keepButton?.style).toBe('cancel');
      expect(discardButton?.style).toBe('destructive');

      await act(async () => {
        keepButton?.onPress?.();
      });
      expect(screen).toHavePathname('/train/new-routine');
      expect(screen.getByLabelText('Routine name').props.value).toBe('Upper lower');

      await act(async () => {
        discardButton?.onPress?.();
      });
      await waitFor(() => expect(screen).toHavePathname('/train'));
      expect(await routines.list()).toEqual([]);
    } finally {
      await app?.unmount();
      alertSpy.mockRestore();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'swaps an exercise through the picker, keeping its place and targets',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));

    const existing = Routine.parse({
      id: '01930000-0000-7000-8000-000000000011',
      name: 'Push pull',
      days: [
        {
          id: '01930000-0000-7000-8000-000000000012',
          name: 'Push',
          exercises: [
            {
              id: '01930000-0000-7000-8000-000000000013',
              exerciseId: 'Barbell_Squat',
              sets: 5,
              reps: 5,
            },
            {
              id: '01930000-0000-7000-8000-000000000014',
              exerciseId: 'Pushups',
              sets: 2,
              reps: 20,
            },
          ],
        },
      ],
    });

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const routines = createRoutineStore(db, person);

      await routines.save(existing);

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => createWorkoutStore(db, person)}>
              <RoutineStoreContext value={async () => routines}>{children}</RoutineStoreContext>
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
          'train/new-routine': NewRoutine,
          'train/routine-exercise': RoutineExercise,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await fireEvent.press(await screen.findByRole('button', { name: 'Push pull, 1 day' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      await fireEvent.press(await screen.findByRole('button', { name: 'Edit routine' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));

      const squat = await screen.findByLabelText('Barbell Squat, 5 sets of 5 reps');

      await fireEvent(squat, 'accessibilityAction', { nativeEvent: { actionName: 'swap' } });
      await waitFor(() => expect(screen).toHavePathname('/train/routine-exercise'));
      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'pullups');
      await fireEvent.press(screen.getByRole('button', { name: 'Pullups, Body only' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));
      expect(screen.getByLabelText('Pullups, 5 sets of 5 reps')).toBeTruthy();

      await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      expect((await routines.list())[0]?.days[0]?.exercises).toEqual([
        { id: '01930000-0000-7000-8000-000000000013', exerciseId: 'Pullups', sets: 5, reps: 5 },
        { id: '01930000-0000-7000-8000-000000000014', exerciseId: 'Pushups', sets: 2, reps: 20 },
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
  'opens exercise details from the routine editor without losing unsaved draft edits and keeps Ask Compound hidden',
  async () => {
    const { db, native } = openTestDatabase();
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));

    const existing = Routine.parse({
      id: '01930000-0000-7000-8000-000000000021',
      name: 'Push pull',
      days: [
        {
          id: '01930000-0000-7000-8000-000000000022',
          name: 'Push',
          exercises: [
            {
              id: '01930000-0000-7000-8000-000000000023',
              exerciseId: 'Barbell_Squat',
              sets: 3,
              reps: 8,
            },
          ],
        },
      ],
    });

    let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

    try {
      await migrateLocalDatabase(db);
      const routines = createRoutineStore(db, person);

      await routines.save(existing);

      function Wrapper({ children }: { children: ReactNode }) {
        return (
          <AuthClientContext value={authClient}>
            <WorkoutStoreContext value={async () => createWorkoutStore(db, person)}>
              <RoutineStoreContext value={async () => routines}>{children}</RoutineStoreContext>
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
          'train/new-routine': NewRoutine,
        },
        { initialUrl: '/train', wrapper: Wrapper },
      );

      await fireEvent.press(await screen.findByRole('button', { name: 'Push pull, 1 day' }));
      await waitFor(() => expect(screen).toHavePathname('/train/routine'));
      await fireEvent.press(await screen.findByRole('button', { name: 'Edit routine' }));
      await waitFor(() => expect(screen).toHavePathname('/train/new-routine'));

      await fireEvent.changeText(screen.getByLabelText('Day 1 name'), 'Heavy Push');
      await fireEvent.press(screen.getByRole('button', { name: '5 sets' }));

      const squat = screen.getByRole('button', { name: 'Barbell Squat, 5 sets of 8 reps' });

      await fireEvent(squat, 'pressIn');
      await fireEvent.press(squat);
      expect(screen).toHavePathname('/train/new-routine');
      await screen.findByRole('header', { name: 'How to do it' });
      expect(screen.queryByRole('button', { name: 'Ask Compound' })).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
      expect(screen.queryByRole('header', { name: 'How to do it' })).toBeNull();
      expect(screen).toHavePathname('/train/new-routine');
      expect(screen.getByLabelText('Day 1 name').props.value).toBe('Heavy Push');
      expect(
        screen.getByRole('button', { name: 'Barbell Squat, 5 sets of 8 reps' }),
      ).toBeOnTheScreen();
    } finally {
      await app?.unmount();
      network.mockRestore();
      native.close();
    }
  },
  LONG_FLOW_MS,
);
