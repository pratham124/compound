import { SyncBatch, SyncKey, UserId, type SyncChange } from '@compound/contracts';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { z } from 'zod';

import RootLayout from '../../app/_layout.tsx';
import TabsLayout from '../../app/(tabs)/_layout.tsx';
import Train from '../../app/(tabs)/train.tsx';
import ExerciseInfo from '../../app/exercises/[id].tsx';
import Exercises from '../../app/exercises/index.tsx';
import NewExercise from '../../app/exercises/new.tsx';
import AddExercise from '../../app/train/add-exercise.tsx';
import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { OutboxSyncDeviceContext, type OutboxSyncDevice } from '../sync/OutboxSync.tsx';
import * as deviceWorkoutStoreModule from '../workout/deviceWorkoutStore.ts';
import { WorkoutStoreContext } from '../workout/WorkoutStoreContext.ts';
import { Workout } from '../workout/workout.ts';
import { createWorkoutStore, type WorkoutStore } from '../workout/workoutStore.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { CustomExercise } from './customExercise.ts';
import { createCustomExerciseStore, type CustomExerciseStore } from './customExerciseStore.ts';
import { CustomExerciseStoreContext } from './CustomExerciseStoreContext.ts';
import { customExerciseSyncKind } from './customExerciseSyncKind.ts';

// Each step waits on the router and the database, and the suite runs beside the server's in CI.
const LONG_FLOW_MS = 30_000;

void globalThis.fetch;

void globalThis.Response;

const person = UserId.parse('00000000-0000-4000-8000-000000000001');

const authClient: ShellAuthClient = {
  useSession: () => ({
    data: { user: { id: person, name: 'Test person', email: 'person@example.test' } },
    isPending: false,
  }),
  getCookie: async () => '',
  signOut: async () => {},
};

const hold = CustomExercise.parse({
  id: '01930000-0000-7000-8000-000000000011',
  name: 'Sissy squat hold',
  primaryMuscle: 'quadriceps',
  equipment: 'body only',
});

const holdWorkout = Workout.parse({
  id: '01930000-0000-7000-8000-000000000021',
  startedAt: 1000,
  finishedAt: 2000,
  exercises: [
    {
      id: '01930000-0000-7000-8000-000000000022',
      exerciseId: hold.id,
      sets: [
        {
          id: '01930000-0000-7000-8000-000000000023',
          reps: '12',
          weight: '',
          unit: 'kg',
          done: true,
        },
      ],
    },
  ],
});

async function airplaneMode(): Promise<Response> {
  throw new Error('Airplane mode');
}

/**
 * The app on Train, on a real SQLite database and with no connection, unless `syncServer` answers its sync requests.
 * `wrapStore` can make the database misbehave.
 */
async function openTrain({
  wrapStore = (store) => store,
  seed = async () => {},
  syncServer = airplaneMode,
}: {
  wrapStore?: (store: CustomExerciseStore) => CustomExerciseStore;
  seed?: (stores: { own: CustomExerciseStore; workouts: WorkoutStore }) => Promise<void>;
  syncServer?: typeof globalThis.fetch;
} = {}) {
  process.env.EXPO_PUBLIC_API_URL = 'http://localhost:3000';
  const { db, native } = openTestDatabase();
  const network = jest.spyOn(globalThis, 'fetch').mockImplementation(airplaneMode);
  const database = jest.spyOn(deviceWorkoutStoreModule, 'workoutDatabase').mockResolvedValue(db);
  const device: OutboxSyncDevice = { appVersion: '1.0.0', wakeUps: [], fetch: syncServer };

  await migrateLocalDatabase(db);
  const own = createCustomExerciseStore(db, person);
  const workouts = createWorkoutStore(db, person);
  const openOwn = async () => wrapStore(own);
  const openWorkouts = async () => workouts;

  await seed({ own, workouts });

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <AuthClientContext value={authClient}>
        <OutboxSyncDeviceContext value={device}>
          <WorkoutStoreContext value={openWorkouts}>
            <CustomExerciseStoreContext value={openOwn}>{children}</CustomExerciseStoreContext>
          </WorkoutStoreContext>
        </OutboxSyncDeviceContext>
      </AuthClientContext>
    );
  }

  const app = await renderRouter(
    {
      _layout: RootLayout,
      '(tabs)/_layout': TabsLayout,
      '(tabs)/train': Train,
      'train/add-exercise': AddExercise,
      'exercises/index': Exercises,
      'exercises/new': NewExercise,
      'exercises/[id]': ExerciseInfo,
    },
    { initialUrl: '/train', wrapper: Wrapper },
  );

  await screen.findByRole('button', { name: 'Start workout' });

  return {
    db,
    own,
    workouts,
    close: async () => {
      await app.unmount();
      network.mockRestore();
      database.mockRestore();
      native.close();
    },
  };
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

it(
  'adds an exercise the list does not have from the logger, with no connection, and logs it straight away',
  async () => {
    const phone = await openTrain();

    try {
      await press('Start workout');
      await fireEvent.press(await screen.findByRole('button', { name: 'Add exercise' }));
      await waitFor(() => expect(screen).toHavePathname('/train/add-exercise'));
      await fireEvent.changeText(screen.getByLabelText('Search exercises'), ' Landmine twist ');
      expect(screen.getByText('No matching exercises')).toBeOnTheScreen();

      await press('Add your own exercise');
      expect(screen.getByLabelText('Exercise name').props.value).toBe('Landmine twist');
      expect(screen.getByRole('button', { name: 'Save exercise' })).toBeDisabled();
      await press('Abdominals');
      expect(screen.getByRole('button', { name: 'Save exercise' })).toBeDisabled();
      await press('Barbell');
      await press('Save exercise');

      await waitFor(() => expect(screen).toHavePathname('/train'));
      expect(screen.getByRole('button', { name: 'Landmine twist' })).toBeOnTheScreen();

      const [saved] = await phone.own.list();

      expect(saved).toMatchObject({
        name: 'Landmine twist',
        primaryMuscle: 'abdominals',
        equipment: 'barbell',
      });
      expect((await phone.workouts.active())?.exercises.map((card) => card.exerciseId)).toEqual([
        saved?.id,
      ]);
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'goes back from the form to the search as it was left, in the same sheet',
  async () => {
    const phone = await openTrain();

    try {
      await press('Start workout');
      await fireEvent.press(await screen.findByRole('button', { name: 'Add exercise' }));
      await waitFor(() => expect(screen).toHavePathname('/train/add-exercise'));
      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'incline dumbbell p');
      await press('Chest');
      await press('Add your own exercise');
      expect(screen.getByLabelText('Exercise name')).toBeOnTheScreen();

      await press('Back to exercises');

      expect(screen.queryByLabelText('Exercise name')).toBeNull();
      expect(screen).toHavePathname('/train/add-exercise');
      expect(screen.getByLabelText('Search exercises').props.value).toBe('incline dumbbell p');
      expect(screen.getByRole('button', { name: 'Chest' })).toBeSelected();
      expect(
        screen.getByRole('button', { name: 'Incline Dumbbell Press, Dumbbell' }),
      ).toBeOnTheScreen();
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'opens the form from a link that gives the name twice, using the first',
  async () => {
    const phone = await openTrain();

    try {
      await act(() => router.push('/exercises/new?name=Landmine%20twist&name=Other'));
      expect((await screen.findByLabelText('Exercise name')).props.value).toBe('Landmine twist');
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  "opens the new exercise's page when it is added while browsing, and the list then finds it by name and by muscle",
  async () => {
    const phone = await openTrain();

    try {
      await press('Search exercises');
      await waitFor(() => expect(screen).toHavePathname('/exercises'));
      await press('Add your own exercise');
      await waitFor(() => expect(screen).toHavePathname('/exercises/new'));
      await fireEvent.changeText(screen.getByLabelText('Exercise name'), 'Sissy squat hold');
      await press('Quadriceps');
      await press('Body only');
      await press('Save exercise');

      expect(await screen.findByRole('header', { name: 'Sissy squat hold' })).toBeOnTheScreen();
      await act(() => router.back());
      await waitFor(() => expect(screen).toHavePathname('/exercises'));
      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'SISSY squat h');
      await press('Legs');
      expect(screen.getByRole('button', { name: 'Sissy squat hold, Body only' })).toBeOnTheScreen();
      await press('Chest');
      expect(screen.queryByRole('button', { name: 'Sissy squat hold, Body only' })).toBeNull();
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'keeps the form filled in when the phone cannot save, and a retry adds the exercise once',
  async () => {
    let failing = true;

    const phone = await openTrain({
      wrapStore: (store) => ({
        ...store,
        save: async (exercise) => {
          // The write that fails here still reached the disk, the worst case for a duplicate.
          await store.save(exercise);

          if (failing) {
            throw new Error('disk I/O error');
          }
        },
      }),
    });

    try {
      await act(() => router.push('/exercises/new'));
      await fireEvent.changeText(await screen.findByLabelText('Exercise name'), 'Landmine twist');
      await press('Abdominals');
      await press('Barbell');
      await press('Save exercise');
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not save the exercise. Try again.',
      );
      expect(screen.getByLabelText('Exercise name').props.value).toBe('Landmine twist');

      failing = false;
      await press('Save exercise');
      await screen.findByRole('header', { name: 'Landmine twist' });
      expect(await phone.own.list()).toHaveLength(1);
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  "says when the person's own exercises could not be read, and Retry brings them back",
  async () => {
    let failing = true;

    const phone = await openTrain({
      wrapStore: (store) => ({
        ...store,
        list: async () => {
          if (failing) {
            throw new Error('disk I/O error');
          }

          return store.list();
        },
      }),
    });

    try {
      await press('Search exercises');
      await fireEvent.press(
        await screen.findByRole('button', {
          name: 'Could not open your own exercises. Retry',
        }),
      );
      failing = false;
      await press('Could not open your own exercises. Retry');
      expect(
        await screen.findByRole('button', { name: 'Add your own exercise' }),
      ).toBeOnTheScreen();
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  "counts a body-only exercise of the person's own toward most reps, on Train and as best yet in the logger",
  async () => {
    const phone = await openTrain({
      seed: async ({ own, workouts }) => {
        await own.save(hold);
        await workouts.save(holdWorkout);
      },
    });

    try {
      expect(
        await screen.findByRole('button', { name: /^Sissy squat hold, most reps 12,/ }),
      ).toBeOnTheScreen();

      await press('Start workout');
      await fireEvent.press(await screen.findByRole('button', { name: 'Add exercise' }));
      await waitFor(() => expect(screen).toHavePathname('/train/add-exercise'));
      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'sissy squat hold');
      await press('Sissy squat hold, Body only');
      await waitFor(() => expect(screen).toHavePathname('/train'));
      await fireEvent.changeText(screen.getByLabelText('Set 1 reps'), '13');
      await fireEvent.press(screen.getByRole('checkbox', { name: 'Set 1 done' }));
      expect(screen.getByLabelText('Set 1, best yet')).toBeOnTheScreen();
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'shows a most-reps record once the exercise downloads, when its workout was already on the phone',
  async () => {
    const phone = await openTrain({ seed: ({ workouts }) => workouts.save(holdWorkout) });
    const { id, ...body } = hold;

    try {
      await act(async () => {});
      expect(screen.queryByText('Sissy squat hold')).toBeNull();

      await act(async () => {
        await customExerciseSyncKind.receive(
          phone.db,
          {
            userId: person,
            itemId: id,
            changedAt: 1000,
            key: SyncKey.parse('01930000-0000-7000-8000-0000000000aa'),
            body,
          },
          { sql: '1', params: [] },
        );
      });

      expect(
        await screen.findByRole('button', { name: /^Sissy squat hold, most reps 12,/ }),
      ).toBeOnTheScreen();
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'downloads custom exercises before workouts and routines when the app opens, and uploads one added here',
  async () => {
    const asked: string[] = [];
    const uploaded: SyncChange[] = [];
    const { id, ...body } = hold;

    const syncServer: typeof globalThis.fetch = async (input, init) => {
      if (init?.method === 'GET') {
        const kind = new URL(z.string().parse(input)).searchParams.get('kind') ?? '';

        asked.push(kind);

        const items =
          kind === 'custom-exercise'
            ? [
                {
                  itemId: id,
                  changedAt: 1000,
                  key: '01930000-0000-7000-8000-0000000000aa',
                  body,
                },
              ]
            : [];

        return new Response(JSON.stringify({ items, cursor: null, more: false }));
      }

      const { changes } = SyncBatch.parse(JSON.parse(z.string().parse(init?.body)));

      uploaded.push(...changes);

      return new Response(
        JSON.stringify({ results: changes.map(({ key }) => ({ key, outcome: 'applied' })) }),
      );
    };

    const phone = await openTrain({ syncServer });

    try {
      await waitFor(() => expect(asked).toEqual(['custom-exercise', 'workout', 'routine']));

      await press('Search exercises');
      await waitFor(() => expect(screen).toHavePathname('/exercises'));
      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'sissy squat hold');
      expect(
        await screen.findByRole('button', { name: 'Sissy squat hold, Body only' }),
      ).toBeOnTheScreen();

      await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'Landmine twist');
      await press('Add your own exercise');
      await waitFor(() => expect(screen).toHavePathname('/exercises/new'));
      await press('Abdominals');
      await press('Barbell');
      await press('Save exercise');
      await waitFor(() => expect(uploaded).toHaveLength(1));

      const [saved] = (await phone.own.list()).filter(({ name }) => name === 'Landmine twist');

      expect(uploaded[0]).toMatchObject({
        kind: 'custom-exercise',
        itemId: saved?.id,
        body: { name: 'Landmine twist', primaryMuscle: 'abdominals', equipment: 'barbell' },
      });
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'takes no more than 60 characters of a name, whether searched for or typed, and never half an emoji',
  async () => {
    const phone = await openTrain();

    const atLimit = `${'a'.repeat(59)}💪`;

    try {
      await act(() =>
        router.push({ pathname: '/exercises/new', params: { name: `${atLimit}💪` } }),
      );
      expect((await screen.findByLabelText('Exercise name')).props.value).toBe(atLimit);
      await fireEvent.changeText(screen.getByLabelText('Exercise name'), `${'b'.repeat(60)}c`);
      expect(screen.getByLabelText('Exercise name').props.value).toBe('b'.repeat(60));
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);

it(
  'refuses a name already in the list, bundled or the person’s own, whatever its case or spaces, and says so',
  async () => {
    const phone = await openTrain({
      seed: async ({ own }) => {
        await own.save(
          CustomExercise.parse({
            id: '01930000-0000-7000-8000-000000000011',
            name: 'Landmine twist',
            primaryMuscle: 'abdominals',
            equipment: 'barbell',
          }),
        );
      },
    });

    const type = (name: string) =>
      fireEvent.changeText(screen.getByLabelText('Exercise name'), name);

    try {
      await act(() => router.push('/exercises/new'));
      await screen.findByLabelText('Exercise name');
      await press('Chest');
      await press('Cable');

      await type(' barbell SQUAT ');
      expect(screen.getByRole('alert')).toHaveTextContent(
        'There’s already an exercise with that name.',
      );
      expect(screen.getByRole('button', { name: 'Save exercise' })).toBeDisabled();

      await type('LANDMINE twist');
      expect(screen.getByRole('alert')).toHaveTextContent(
        'There’s already an exercise with that name.',
      );
      expect(screen.getByRole('button', { name: 'Save exercise' })).toBeDisabled();

      await type('Landmine twist, slow');
      expect(screen.queryByRole('alert')).toBeNull();
      await press('Save exercise');
      await screen.findByRole('header', { name: 'Landmine twist, slow' });
      expect(await phone.own.list()).toHaveLength(2);
    } finally {
      await phone.close();
    }
  },
  LONG_FLOW_MS,
);
