import { SyncKey, UserId } from '@compound/contracts';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import RootLayout from '../../app/_layout.tsx';
import TabsLayout from '../../app/(tabs)/_layout.tsx';
import Train from '../../app/(tabs)/train.tsx';
import SaveDay from '../../app/train/save-day.tsx';
import WorkoutFinished from '../../app/train/workout-finished.tsx';
import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase, type LocalDatabase } from '../localDatabase/migrations.ts';
import { colors } from '../theme/tokens.ts';
import { WorkoutStoreContext } from '../workout/WorkoutStoreContext.ts';
import { Workout } from '../workout/workout.ts';
import { createWorkoutStore } from '../workout/workoutStore.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { Routine } from './routine.ts';
import { RoutineStoreContext } from './RoutineStoreContext.ts';
import { createRoutineStore, type RoutineStore } from './routineStore.ts';
import { routineSyncKind } from './routineSyncKind.ts';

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

const id = (n: number) => `01930000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const upperLower = Routine.parse({
  id: id(1),
  name: 'Upper/lower',
  days: [{ id: id(2), name: 'Upper', exercises: [] }],
});

const pushPull = Routine.parse({
  id: id(3),
  name: 'Push pull',
  days: [
    { id: id(4), name: 'Push', exercises: [] },
    { id: id(5), name: 'Pull', exercises: [] },
  ],
});

const doneSet = (n: number, reps: string) => ({
  id: id(n),
  reps,
  weight: '',
  unit: 'kg',
  done: true,
});

const legDay = Workout.parse({
  id: id(50),
  startedAt: 1_000_000,
  finishedAt: 4_000_000,
  exercises: [
    {
      id: id(51),
      exerciseId: 'Barbell_Squat',
      sets: [doneSet(52, '5'), doneSet(53, '5'), doneSet(54, '5')],
    },
    { id: id(55), exerciseId: 'Pushups', sets: [doneSet(56, '20')] },
  ],
});

type App = { routines: RoutineStore; db: LocalDatabase };

type Phone = {
  workout?: Workout;
  saved?: Routine[];
  wrapStore?: (store: RoutineStore) => RoutineStore;
  /** The workout id in the link to Workout finished; `workout`'s own unless given. */
  linkId?: string;
  /** The workouts database refuses to open. */
  workoutsFail?: boolean;
};

/** Opens Workout finished, offline, with `workout` and these routines already on the phone. */
async function openWorkoutFinished(
  {
    workout = legDay,
    saved = [],
    wrapStore = (store) => store,
    linkId = workout.id,
    workoutsFail = false,
  }: Phone,
  check: (app: App) => Promise<void>,
) {
  const { db, native } = openTestDatabase();
  const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));
  let app: Awaited<ReturnType<typeof renderRouter>> | undefined;

  try {
    await migrateLocalDatabase(db);
    const routines = createRoutineStore(db, person);
    const workouts = createWorkoutStore(db, person);

    await workouts.save(workout);

    for (const routine of saved) {
      await routines.save(routine);
    }

    const shown = wrapStore(routines);
    const openRoutines = async () => shown;

    const openWorkouts = async () => {
      if (workoutsFail) {
        throw new Error('disk locked');
      }

      return workouts;
    };

    function Wrapper({ children }: { children: ReactNode }) {
      return (
        <AuthClientContext value={authClient}>
          <WorkoutStoreContext value={openWorkouts}>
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
        'train/workout-finished': WorkoutFinished,
        'train/save-day': SaveDay,
      },
      { initialUrl: `/train/workout-finished?id=${linkId}`, wrapper: Wrapper },
    );

    await check({ routines, db });
  } finally {
    await app?.unmount();
    network.mockRestore();
    native.close();
  }
}

function onWorkoutFinished(phone: Phone, check: (app: App) => Promise<void>) {
  return openWorkoutFinished(phone, async (app) => {
    await screen.findByLabelText(/^Sets done: /);
    await check(app);
  });
}

async function openSheet() {
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Save as a day, add to a routine' }),
  );
  await waitFor(() => expect(screen).toHavePathname('/train/save-day'));
}

it(
  'saves the workout as the last day of the routine picked, with no connection, and says where it went',
  () =>
    onWorkoutFinished({ saved: [upperLower, pushPull] }, async ({ routines }) => {
      await openSheet();
      expect(screen.queryByRole('button', { name: 'Ask Compound' })).toBeNull();

      await fireEvent.changeText(screen.getByLabelText('Day name'), 'Legs');
      await fireEvent.press(
        await screen.findByRole('button', { name: 'Push pull, Adds Legs as day 3' }),
      );

      await waitFor(() => expect(screen).toHavePathname('/train/workout-finished'));
      expect(await screen.findByText('Saved to Push pull')).toHaveProp(
        'accessibilityLiveRegion',
        'polite',
      );
      expect(screen.queryByRole('button', { name: /^Save as a day/ })).toBeNull();

      const [untouched, changed] = await routines.list();

      expect(untouched).toEqual(upperLower);
      expect(changed?.days.map((day) => day.name)).toEqual(['Push', 'Pull', 'Legs']);
      expect(changed?.days.at(-1)?.exercises).toMatchObject([
        { exerciseId: 'Barbell_Squat', sets: 3, reps: 5 },
        { exerciseId: 'Pushups', sets: 1, reps: 20 },
      ]);
    }),
  LONG_FLOW_MS,
);

it(
  'adds the day after one that arrived while the sheet was open, keeping both',
  () =>
    onWorkoutFinished({ saved: [pushPull] }, async ({ routines }) => {
      await openSheet();
      const row = await screen.findByRole('button', { name: 'Push pull, Adds Day 3' });
      const arms = Routine.shape.days.element.parse({ id: id(6), name: 'Arms', exercises: [] });

      await routines.save({ ...pushPull, days: [...pushPull.days, arms] });
      await fireEvent.press(row);

      await waitFor(() => expect(screen).toHavePathname('/train/workout-finished'));
      expect((await routines.list())[0]?.days.map((day) => day.name)).toEqual([
        'Push',
        'Pull',
        'Arms',
        'Day 4',
      ]);
    }),
  LONG_FLOW_MS,
);

it(
  "won't add a fifteenth day to a routine that has its fourteen",
  () => {
    const full = Routine.parse({
      id: id(7),
      name: 'Two weeks',
      days: Array.from({ length: 14 }, (_, index) => ({
        id: id(100 + index),
        name: `Day ${index + 1}`,
        exercises: [],
      })),
    });

    return onWorkoutFinished({ saved: [full, pushPull] }, async () => {
      await openSheet();
      expect(
        await screen.findByRole('button', { name: 'Two weeks, Full at 14 days' }),
      ).toBeDisabled();
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Push pull, Active, adds Day 3' })).toBeEnabled(),
      );
    });
  },
  LONG_FLOW_MS,
);

it(
  'saves the workout as a new one-day routine, which needs a name, and numbers a day left unnamed',
  () =>
    onWorkoutFinished({}, async ({ routines }) => {
      await openSheet();
      await fireEvent.press(await screen.findByRole('button', { name: 'New routine' }));
      expect(screen.getByRole('button', { name: 'Save routine' })).toBeDisabled();
      expect(screen.getByLabelText('Routine name')).toHaveProp('returnKeyType', 'done');

      await fireEvent.changeText(screen.getByLabelText('Routine name'), 'Leg blast');
      await fireEvent.press(screen.getByRole('button', { name: 'Save routine' }));

      await waitFor(() => expect(screen).toHavePathname('/train/workout-finished'));
      expect(await screen.findByText('Saved to Leg blast')).toBeTruthy();
      expect(await routines.list()).toMatchObject([
        {
          name: 'Leg blast',
          days: [
            {
              name: 'Day 1',
              exercises: [{ exerciseId: 'Barbell_Squat' }, { exerciseId: 'Pushups' }],
            },
          ],
        },
      ]);
    }),
  LONG_FLOW_MS,
);

it(
  'keeps the sheet and the typed name when the phone refuses the save, and a retry adds the day once',
  () => {
    let refuse = true;

    return onWorkoutFinished(
      {
        saved: [pushPull],
        wrapStore: (store) => ({
          ...store,
          save: async (routine) => {
            if (refuse) {
              throw new Error('disk full');
            }

            await store.save(routine);
          },
        }),
      },
      async ({ routines }) => {
        await openSheet();
        await fireEvent.changeText(screen.getByLabelText('Day name'), 'Legs');
        const row = { name: 'Push pull, Adds Legs as day 3' };

        await fireEvent.press(await screen.findByRole('button', row));
        await screen.findByText('Could not save the day. Try again.');
        expect(screen).toHavePathname('/train/save-day');
        expect(await routines.list()).toEqual([pushPull]);

        refuse = false;
        await fireEvent.press(screen.getByRole('button', row));
        await waitFor(() => expect(screen).toHavePathname('/train/workout-finished'));
        expect((await routines.list())[0]?.days.map((day) => day.name)).toEqual([
          'Push',
          'Pull',
          'Legs',
        ]);
      },
    );
  },
  LONG_FLOW_MS,
);

it(
  'tells VoiceOver where the day went once, when the save lands, and nothing when it is refused',
  () => {
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});

    let refuse = true;
    let reads = 0;

    // React Native's Jest setup already makes this a mock, so spyOn returns it with earlier tests' calls.
    announce.mockClear();

    return onWorkoutFinished(
      {
        saved: [pushPull],
        wrapStore: (store) => ({
          list: () => {
            reads += 1;

            return store.list();
          },
          save: async (routine) => {
            if (refuse) {
              throw new Error('disk full');
            }

            await store.save(routine);
          },
        }),
      },
      async ({ db }) => {
        const row = { name: 'Push pull, Adds Day 3' };

        await openSheet();
        await fireEvent.press(await screen.findByRole('button', row));
        await screen.findByText('Could not save the day. Try again.');
        expect(announce).not.toHaveBeenCalled();

        refuse = false;
        await fireEvent.press(screen.getByRole('button', row));
        await waitFor(() => expect(screen).toHavePathname('/train/workout-finished'));
        await screen.findByText('Saved to Push pull');
        expect(announce.mock.calls).toEqual([['Saved to Push pull']]);

        // Another routine downloading redraws the screen, which must not say it again.
        const readsBefore = reads;

        await act(async () => {
          await routineSyncKind.receive(
            db,
            {
              userId: person,
              itemId: upperLower.id,
              changedAt: 1000,
              key: SyncKey.parse(id(200)),
              body: { name: upperLower.name, days: upperLower.days },
            },
            { sql: '1', params: [] },
          );
        });
        await waitFor(() => expect(reads).toBeGreaterThan(readsBefore));
        await act(async () => {});
        expect(announce).toHaveBeenCalledTimes(1);
      },
    );
  },
  LONG_FLOW_MS,
);

it(
  'drops the failed save message when moving between choosing a routine and naming a new one',
  () =>
    onWorkoutFinished(
      {
        saved: [pushPull],
        wrapStore: (store) => ({
          ...store,
          save: async () => {
            throw new Error('disk full');
          },
        }),
      },
      async () => {
        const message = 'Could not save the day. Try again.';

        await openSheet();
        await fireEvent.press(await screen.findByRole('button', { name: 'Push pull, Adds Day 3' }));
        await screen.findByText(message);

        await fireEvent.press(screen.getByRole('button', { name: 'New routine' }));
        await fireEvent.changeText(screen.getByLabelText('Routine name'), 'Leg blast');
        expect(screen.queryByText(message)).toBeNull();

        await fireEvent.press(screen.getByRole('button', { name: 'Save routine' }));
        await screen.findByText(message);

        await fireEvent.press(screen.getByRole('button', { name: 'Back to the routines' }));
        expect(screen.getByLabelText('Day name')).toBeTruthy();
        expect(screen.queryByText(message)).toBeNull();
      },
    ),
  LONG_FLOW_MS,
);

it(
  "underlines the day name in the accent only while it's being typed in",
  () =>
    onWorkoutFinished({}, async () => {
      await openSheet();

      const underline = () =>
        StyleSheet.flatten(screen.getByLabelText('Day name').props.style).borderBottomColor;

      expect(underline()).toBe(colors.light.separatorStrong);
      await fireEvent(screen.getByLabelText('Day name'), 'focus');
      expect(underline()).toBe(colors.light.accent);
      await fireEvent(screen.getByLabelText('Day name'), 'blur');
      expect(underline()).toBe(colors.light.separatorStrong);
    }),
  LONG_FLOW_MS,
);

it(
  "says the workout couldn't be loaded, and offers nothing to tap, when the link's day id is no good",
  () =>
    onWorkoutFinished({ saved: [pushPull] }, async () => {
      await openSheet();
      const row = { name: 'Push pull, Adds Day 3' };

      // The id is spoiled after the workout has loaded, so a disabled row can only be down to the id.
      await waitFor(() => expect(screen.getByRole('button', row)).toBeEnabled());
      await act(async () => router.setParams({ day: 'nonsense' }));

      await screen.findByText('Could not load this workout.');
      expect(screen.getByRole('button', row)).toBeDisabled();
      expect(screen.getByRole('button', { name: 'New routine' })).toBeDisabled();
    }),
  LONG_FLOW_MS,
);

it.each([
  ["the link's workout id is no good", { linkId: 'nonsense' }],
  ["the workouts database won't open", { workoutsFail: true }],
])(
  "Workout finished says it couldn't load the workout, rather than loading forever, when %s",
  (_, phone) =>
    openWorkoutFinished(phone, async () => {
      expect(await screen.findByText('Could not load this workout.')).toBeTruthy();
      expect(screen.queryByText('Loading workout…')).toBeNull();
    }),
  LONG_FLOW_MS,
);

/** A store whose saves wait until `release` is called. */
function heldSaves() {
  let release: () => void = () => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const wrapStore = (store: RoutineStore): RoutineStore => ({
    ...store,
    save: async (routine) => {
      await gate;
      await store.save(routine);
    },
  });

  return { wrapStore, release: () => release() };
}

it(
  "can't be closed or sent elsewhere while a save is running, then closes once when it finishes",
  () => {
    const { wrapStore, release } = heldSaves();

    return onWorkoutFinished({ saved: [upperLower, pushPull], wrapStore }, async ({ routines }) => {
      await openSheet();
      await fireEvent.press(await screen.findByRole('button', { name: 'Push pull, Adds Day 3' }));
      expect(
        screen.getByRole('button', { name: 'Upper/lower, Active, adds Day 2' }),
      ).toBeDisabled();
      expect(screen.getByText('Active, adds Day 2')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'New routine' })).toBeDisabled();

      await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
      expect(screen).toHavePathname('/train/save-day');
      // A swipe down or Android back removes the screen without going through Close.
      await act(async () => router.back());
      expect(screen).toHavePathname('/train/save-day');

      release();
      await screen.findByText('Saved to Push pull');
      expect(screen).toHavePathname('/train/workout-finished');
      expect((await routines.list()).map((routine) => routine.days.length)).toEqual([1, 3]);
    });
  },
  LONG_FLOW_MS,
);

it(
  'stays on the name step while a new routine is being saved',
  () => {
    const { wrapStore, release } = heldSaves();

    return onWorkoutFinished({ wrapStore }, async () => {
      await openSheet();
      await fireEvent.press(await screen.findByRole('button', { name: 'New routine' }));
      await fireEvent.changeText(screen.getByLabelText('Routine name'), 'Leg blast');
      await fireEvent.press(screen.getByRole('button', { name: 'Save routine' }));

      await fireEvent.press(screen.getByRole('button', { name: 'Back to the routines' }));
      expect(screen.getByLabelText('Routine name')).toBeTruthy();

      release();
      expect(await screen.findByText('Saved to Leg blast')).toBeTruthy();
    });
  },
  LONG_FLOW_MS,
);

it(
  "doesn't offer to save a workout started from a routine day",
  () => {
    const workout = Workout.parse({
      ...legDay,
      routineDay: {
        routineId: upperLower.id,
        dayId: id(2),
        routineName: 'Upper/lower',
        dayName: 'Upper',
      },
    });

    return onWorkoutFinished({ workout, saved: [upperLower] }, async () => {
      expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Save as a day/ })).toBeNull();
    });
  },
  LONG_FLOW_MS,
);

it(
  "doesn't offer to save a workout with no exercises",
  () =>
    onWorkoutFinished({ workout: { ...legDay, exercises: [] } }, async () => {
      expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Save as a day/ })).toBeNull();
    }),
  LONG_FLOW_MS,
);
