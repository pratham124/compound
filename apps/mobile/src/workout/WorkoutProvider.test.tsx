import { Exercise, UserId } from '@compound/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text, View } from 'react-native';

import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { weightsOf } from './personalRecords.ts';
import { AccountWorkouts, WorkoutProvider, useWorkouts } from './WorkoutProvider.tsx';
import { WorkoutStoreContext } from './WorkoutStoreContext.ts';
import { Workout, WorkoutExerciseId, WorkoutSetId } from './workout.ts';
import { createWorkoutStore } from './workoutStore.ts';
import { openTestDatabase } from './workoutTestDatabase.ts';

const person = UserId.parse('00000000-0000-4000-8000-000000000001');

const otherPerson = UserId.parse('00000000-0000-4000-8000-000000000002');

const populatedWorkout = Workout.parse({
  id: '00000000-0000-4000-8000-000000000003',
  startedAt: 1000,
  finishedAt: null,
  exercises: [
    {
      id: '00000000-0000-4000-8000-000000000004',
      exerciseId: 'Pushups',
      sets: [
        {
          id: '00000000-0000-4000-8000-000000000005',
          reps: '8',
          weight: '22.5',
          unit: 'lb',
          done: true,
        },
        {
          id: '00000000-0000-4000-8000-000000000006',
          reps: '',
          weight: '12.',
          unit: 'lb',
          done: false,
        },
      ],
    },
  ],
});

const unfinishedSet = {
  exerciseId: WorkoutExerciseId.parse('00000000-0000-4000-8000-000000000004'),
  setId: WorkoutSetId.parse('00000000-0000-4000-8000-000000000006'),
};

function Driver() {
  const workouts = useWorkouts();

  return (
    <View>
      <Text>
        {workouts.state.kind === 'ready'
          ? workouts.state.active === null
            ? 'Idle'
            : 'Active'
          : 'Loading'}
      </Text>
      <Text testID="snapshot">
        {workouts.state.kind === 'ready' ? JSON.stringify(workouts.state.active) : 'Loading'}
      </Text>
      <Text>{workouts.error ? 'Save failed' : 'No save error'}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Reload" onPress={workouts.reload}>
        <Text>Reload</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Edit"
        onPress={() => workouts.edit({ kind: 'reps', target: unfinishedSet, reps: '11' })}
      >
        <Text>Edit</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Retry" onPress={workouts.retry}>
        <Text>Retry</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Finish only"
        onPress={() => void workouts.finish()}
      >
        <Text>Finish only</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Edit twice and finish"
        onPress={() => {
          workouts.edit({ kind: 'reps', target: unfinishedSet, reps: '9' });
          workouts.edit({ kind: 'weight', target: unfinishedSet, weight: '15', unit: 'kg' });
          void workouts.finish();
        }}
      >
        <Text>Edit twice and finish</Text>
      </Pressable>
    </View>
  );
}

it('keeps both of two edits made before a render, and stays active until the finished workout is written', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);

    await store.save(populatedWorkout);
    let release = () => {};

    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });

    let finishing = false;

    const open = async () => ({
      ...store,
      save: async (workout: Workout) => {
        if (workout.finishedAt !== null) {
          finishing = true;
          await delayed;
        }

        await store.save(workout);
      },
    });

    await render(
      <WorkoutStoreContext value={open}>
        <AccountWorkouts userId={person}>
          <Driver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    await screen.findByText('Active');
    await fireEvent.press(screen.getByRole('button', { name: 'Edit twice and finish' }));
    await waitFor(() => expect(finishing).toBe(true));
    expect(screen.getByText('Active')).toBeOnTheScreen();
    await act(async () => {
      release();
    });
    await screen.findByText('Idle');
    expect(await store.active()).toBeNull();
    expect((await store.byId(populatedWorkout.id))?.exercises[0]?.sets[1]).toMatchObject({
      reps: '9',
      weight: '15',
      unit: 'kg',
    });
  } finally {
    native.close();
  }
});

it('preserves rejected optimistic edits across in-flight hydration and refocus, retries them, and keeps a rejected finish active', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);

    await store.save(populatedWorkout);
    let releaseRead = () => {};

    const delayedRead = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });

    let reads = 0;
    let rejectWrites = true;

    const open = async () => ({
      ...store,
      active: async () => {
        const snapshot = await store.active();

        reads++;

        if (reads === 2) {
          await delayedRead;
        }

        return snapshot;
      },
      save: async (workout: Workout) => {
        if (rejectWrites) {
          throw new Error('Disk full');
        }

        await store.save(workout);
      },
    });

    await render(
      <WorkoutStoreContext value={open}>
        <AccountWorkouts userId={person}>
          <Driver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    await screen.findByText('Active');
    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(reads).toBe(2));
    await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
    await screen.findByText('Save failed');
    await act(async () => {
      releaseRead();
    });
    expect(screen.getByTestId('snapshot').props.children).toContain('"reps":"11"');
    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(reads).toBe(3));
    expect(screen.getByTestId('snapshot').props.children).toContain('"reps":"11"');
    rejectWrites = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('No save error');
    expect((await store.active())?.exercises[0]?.sets[1]?.reps).toBe('11');
    rejectWrites = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Finish only' }));
    await screen.findByText('Save failed');
    expect(screen.getByText('Active')).toBeOnTheScreen();
    expect((await store.active())?.finishedAt).toBeNull();
  } finally {
    native.close();
  }
});

it('remounts account ownership while the previous account writes and the next account opens', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const first = createWorkoutStore(db, person);
    const second = createWorkoutStore(db, otherPerson);

    const otherWorkout = {
      ...populatedWorkout,
      id: Workout.parse({ ...populatedWorkout, id: '00000000-0000-4000-8000-000000000007' }).id,
      exercises: [],
    };

    await first.save(populatedWorkout);
    await second.save(otherWorkout);
    let releaseWrite = () => {};
    let releaseOpen = () => {};

    const delayedWrite = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });

    const delayedOpen = new Promise<void>((resolve) => {
      releaseOpen = resolve;
    });

    let writing = false;

    const open = async (id: string) => {
      if (id === otherPerson) {
        await delayedOpen;

        return second;
      }

      return {
        ...first,
        save: async (workout: Workout) => {
          writing = true;
          await delayedWrite;
          await first.save(workout);
        },
      };
    };

    function clientFor(id: string): ShellAuthClient {
      return {
        useSession: () => ({
          data: { user: { id, name: 'Test person', email: 'person@example.test' } },
          isPending: false,
        }),
        getCookie: async () => '',
        signOut: async () => {},
      };
    }

    const rendered = await render(
      <AuthClientContext value={clientFor(person)}>
        <WorkoutStoreContext value={open}>
          <WorkoutProvider>
            <Driver />
          </WorkoutProvider>
        </WorkoutStoreContext>
      </AuthClientContext>,
    );

    await screen.findByText('Active');
    await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(writing).toBe(true));
    await rendered.rerender(
      <AuthClientContext value={clientFor(otherPerson)}>
        <WorkoutStoreContext value={open}>
          <WorkoutProvider>
            <Driver />
          </WorkoutProvider>
        </WorkoutStoreContext>
      </AuthClientContext>,
    );
    expect(screen.getByTestId('snapshot')).toHaveTextContent('Loading');
    await act(async () => {
      releaseWrite();
    });
    expect(screen.getByTestId('snapshot')).toHaveTextContent('Loading');
    await act(async () => {
      releaseOpen();
    });
    await screen.findByText('Active');
    expect(screen.getByTestId('snapshot')).toHaveTextContent(JSON.stringify(otherWorkout));
    expect((await first.active())?.exercises[0]?.sets[1]?.reps).toBe('11');
    expect(await second.active()).toEqual(otherWorkout);
  } finally {
    native.close();
  }
});

it('does not read the next account cookie after an old preference refresh was waiting on its local store', async () => {
  const { db, native } = openTestDatabase();
  const previousUrl = process.env.EXPO_PUBLIC_API_URL;

  process.env.EXPO_PUBLIC_API_URL = 'http://server.test';

  const network = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json({ units: 'metric', timeZone: 'America/Vancouver' }));

  try {
    await migrateLocalDatabase(db);
    const first = createWorkoutStore(db, person);
    const second = createWorkoutStore(db, otherPerson);

    await first.saveUnit('lb');
    let releasePreference = () => {};

    const delayedPreference = new Promise<void>((resolve) => {
      releasePreference = resolve;
    });

    let waiting = false;
    let account = person;
    const cookies: string[] = [];

    const client: ShellAuthClient = {
      useSession: () => ({
        data: { user: { id: account, name: 'Test person', email: 'person@example.test' } },
        isPending: false,
      }),
      getCookie: async () => {
        cookies.push(account);

        return `session=${account}`;
      },
      signOut: async () => {},
    };

    const open = async (id: string) =>
      id === otherPerson
        ? second
        : {
            ...first,
            preference: async () => {
              waiting = true;
              await delayedPreference;

              return first.preference();
            },
          };

    function app() {
      return (
        <AuthClientContext value={client}>
          <WorkoutStoreContext value={open}>
            <WorkoutProvider>
              <Driver />
            </WorkoutProvider>
          </WorkoutStoreContext>
        </AuthClientContext>
      );
    }

    const rendered = await render(app());

    await waitFor(() => expect(waiting).toBe(true));
    account = otherPerson;
    await rendered.rerender(app());
    await waitFor(() => expect(cookies).toEqual([otherPerson]));
    await act(async () => {
      releasePreference();
    });
    expect(cookies).toEqual([otherPerson]);
    expect(await first.unit()).toBe('lb');
  } finally {
    native.close();
    network.mockRestore();
    process.env.EXPO_PUBLIC_API_URL = previousUrl;
  }
});

function LastTimeDriver() {
  const { lastTimes, reload, finish } = useWorkouts();
  const pushups = lastTimes.get(Exercise.shape.id.parse('Pushups'));

  return (
    <View>
      <Text>
        {pushups === undefined
          ? 'Nothing from last time'
          : pushups.sets.map((set) => `${set.weight} × ${set.reps}`).join(', ')}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Reload" onPress={reload}>
        <Text>Reload</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Finish"
        onPress={() => void finish()}
      >
        <Text>Finish</Text>
      </Pressable>
    </View>
  );
}

function finishedPushups({ id, weight }: { id: string; weight: string }) {
  return Workout.parse({
    id: `00000000-0000-4000-8000-0000000000${id}`,
    startedAt: 1000,
    finishedAt: 2000 + Number(id),
    exercises: [
      {
        id: `00000000-0000-4000-8000-0000000001${id}`,
        exerciseId: 'Pushups',
        sets: [
          {
            id: `00000000-0000-4000-8000-0000000002${id}`,
            reps: '6',
            weight,
            unit: 'kg',
            done: true,
          },
        ],
      },
    ],
  });
}

it('shows last time with no connection, from a finished workout that is still waiting to upload', async () => {
  const { db, native } = openTestDatabase();

  const network = jest
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(new TypeError('Network request failed'));

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);

    await store.save(finishedPushups({ id: '30', weight: '20' }));
    await store.save(populatedWorkout);
    expect(
      native
        .prepare(
          "SELECT item_id FROM sync_outbox WHERE item_id = '00000000-0000-4000-8000-000000000030'",
        )
        .all(),
    ).toHaveLength(1);

    const offline = async () => {
      throw new TypeError('Network request failed');
    };

    await render(
      <WorkoutStoreContext value={async () => store}>
        <AccountWorkouts userId={person} refreshUnits={offline}>
          <LastTimeDriver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    expect(await screen.findByText('20 × 6')).toBeOnTheScreen();
  } finally {
    native.close();
    network.mockRestore();
  }
});

it('reads last time again on reload, so a workout stored since (such as one downloaded) shows', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);

    await store.save(populatedWorkout);
    await render(
      <WorkoutStoreContext value={async () => store}>
        <AccountWorkouts userId={person}>
          <LastTimeDriver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    expect(await screen.findByText('Nothing from last time')).toBeOnTheScreen();

    await store.save(finishedPushups({ id: '40', weight: '25' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    expect(await screen.findByText('25 × 6')).toBeOnTheScreen();
  } finally {
    native.close();
  }
});

it("drops last time when the workout finishes, so the next workout never shows the previous one's numbers", async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);

    await store.save(finishedPushups({ id: '50', weight: '20' }));
    await store.save(populatedWorkout);
    await render(
      <WorkoutStoreContext value={async () => store}>
        <AccountWorkouts userId={person}>
          <LastTimeDriver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    expect(await screen.findByText('20 × 6')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByText('Nothing from last time')).toBeOnTheScreen();
  } finally {
    native.close();
  }
});

it('shows nothing from last time, not older numbers, when reading it again fails', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);
    let unreadable = false;

    await store.save(finishedPushups({ id: '60', weight: '20' }));
    await store.save(populatedWorkout);

    const open = async () => ({
      ...store,
      lastTimes: async (ids: Parameters<typeof store.lastTimes>[0]) => {
        if (unreadable) {
          throw new Error('database is locked');
        }

        return store.lastTimes(ids);
      },
    });

    await render(
      <WorkoutStoreContext value={open}>
        <AccountWorkouts userId={person}>
          <LastTimeDriver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    expect(await screen.findByText('20 × 6')).toBeOnTheScreen();

    unreadable = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    expect(await screen.findByText('Nothing from last time')).toBeOnTheScreen();
  } finally {
    native.close();
  }
});

function RecordsDriver() {
  const { records, reload, finish } = useWorkouts();
  const pushups = weightsOf(records.get(Exercise.shape.id.parse('Pushups')));

  return (
    <View>
      <Text>
        {pushups === null
          ? 'No records'
          : `Heaviest ${pushups.heaviest.weight} ${pushups.heaviest.unit}`}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Reload" onPress={reload}>
        <Text>Reload</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Finish"
        onPress={() => void finish()}
      >
        <Text>Finish</Text>
      </Pressable>
    </View>
  );
}

it('reads PRs with no connection, and again on reload, so a workout stored since (such as one downloaded) counts', async () => {
  const { db, native } = openTestDatabase();

  const offline = async () => {
    throw new TypeError('Network request failed');
  };

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);

    await store.save(finishedPushups({ id: '70', weight: '20' }));
    await render(
      <WorkoutStoreContext value={async () => store}>
        <AccountWorkouts userId={person} refreshUnits={offline}>
          <RecordsDriver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    expect(await screen.findByText('Heaviest 20 kg')).toBeOnTheScreen();

    await store.save(finishedPushups({ id: '71', weight: '25' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    expect(await screen.findByText('Heaviest 25 kg')).toBeOnTheScreen();
  } finally {
    native.close();
  }
});

it('counts a workout in PRs once it is finished', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);

    await store.save(populatedWorkout);
    await render(
      <WorkoutStoreContext value={async () => store}>
        <AccountWorkouts userId={person}>
          <RecordsDriver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    expect(await screen.findByText('No records')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByText('Heaviest 22.5 lb')).toBeOnTheScreen();
  } finally {
    native.close();
  }
});

it('shows no PRs, not older ones, when reading them again fails', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);
    let unreadable = false;

    await store.save(finishedPushups({ id: '80', weight: '20' }));

    const open = async () => ({
      ...store,
      records: async () => {
        if (unreadable) {
          throw new Error('database is locked');
        }

        return store.records();
      },
    });

    await render(
      <WorkoutStoreContext value={open}>
        <AccountWorkouts userId={person}>
          <RecordsDriver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    expect(await screen.findByText('Heaviest 20 kg')).toBeOnTheScreen();

    unreadable = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    expect(await screen.findByText('No records')).toBeOnTheScreen();
  } finally {
    native.close();
  }
});

function PastDriver() {
  const { past, reload } = useWorkouts();

  return (
    <View>
      <Text>{past.kind === 'ready' ? `${past.workouts.length} past` : `Past ${past.kind}`}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Reload" onPress={reload}>
        <Text>Reload</Text>
      </Pressable>
    </View>
  );
}

it('says past workouts failed, not the older list, when reading them again fails, and recovers on reload', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);
    let unreadable = false;

    await store.save(finishedPushups({ id: '90', weight: '20' }));

    const open = async () => ({
      ...store,
      past: async () => {
        if (unreadable) {
          throw new Error('database is locked');
        }

        return store.past();
      },
    });

    await render(
      <WorkoutStoreContext value={open}>
        <AccountWorkouts userId={person}>
          <PastDriver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    expect(await screen.findByText('1 past')).toBeOnTheScreen();

    unreadable = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    expect(await screen.findByText('Past failed')).toBeOnTheScreen();

    unreadable = false;
    await store.save(finishedPushups({ id: '91', weight: '25' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    expect(await screen.findByText('2 past')).toBeOnTheScreen();
  } finally {
    native.close();
  }
});
