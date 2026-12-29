import { Exercise, SyncKey, UserId } from '@compound/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { createSyncRunner } from '../sync/syncRunner.ts';
import { lastWriteWinsServer } from '../sync/testServer.ts';
import { weightsOf } from './personalRecords.ts';
import { AccountWorkouts, useWorkouts } from './WorkoutProvider.tsx';
import { Workout, type WorkoutId } from './workout.ts';
import { WorkoutStoreContext } from './WorkoutStoreContext.ts';
import { createWorkoutStore } from './workoutStore.ts';
import { workoutSyncKind } from './workoutSyncKind.ts';
import { openTestDatabase } from './workoutTestDatabase.ts';

const person = UserId.parse('01930000-0000-7000-8000-00000000000a');
const squat = Exercise.shape.id.parse('Barbell_Squat');

/** Five squats at one weight, on day `n`. */
function squats(n: number, weight: string, finished = true) {
  return Workout.parse({
    id: `01930000-000${n}-7000-8000-000000000001`,
    startedAt: n * 1_000_000,
    finishedAt: finished ? n * 1_000_000 + 1000 : null,
    exercises: [
      {
        id: `01930000-000${n}-7000-8000-000000000002`,
        exerciseId: squat,
        sets: [
          {
            id: `01930000-000${n}-7000-8000-000000000003`,
            reps: '5',
            weight,
            unit: 'kg',
            done: finished,
          },
        ],
      },
    ],
  });
}

const earlier = squats(1, '90');
const latest = squats(2, '120');
const inProgress = squats(3, '', false);

function Shown() {
  const { records, lastTimes, past, savePast, deletePast } = useWorkouts();
  const record = weightsOf(records.get(squat))?.heaviest.weight ?? 'none';
  const lastTime = lastTimes.get(squat)?.sets[0].weight ?? 'none';
  const count = past.kind === 'ready' ? past.workouts.length : 0;

  return (
    <>
      <Text>{`PR ${record}, last time ${lastTime}, ${count} past`}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Edit"
        onPress={() => void savePast(squats(2, '95'))}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete"
        onPress={() => void deletePast(latest.id)}
      />
    </>
  );
}

async function withHistory(run: (database: ReturnType<typeof openTestDatabase>) => Promise<void>) {
  const database = openTestDatabase();

  try {
    await migrateLocalDatabase(database.db);
    const store = createWorkoutStore(database.db, person);

    for (const workout of [earlier, latest, inProgress]) {
      await store.save(workout);
    }

    const open = async () => store;

    await render(
      <WorkoutStoreContext value={open}>
        <AccountWorkouts userId={person}>
          <Shown />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    expect(await screen.findByText('PR 120, last time 120, 2 past')).toBeOnTheScreen();
    await run(database);
    await screen.unmount();
  } finally {
    database.native.close();
  }
}

it("changes the PR and last time's numbers when the workout behind them is edited", async () => {
  await withHistory(async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByText('PR 95, last time 95, 2 past')).toBeOnTheScreen();
  });
});

it('falls back to the workout before when the one behind them is deleted', async () => {
  await withHistory(async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('PR 90, last time 90, 1 past')).toBeOnTheScreen();
  });
});

it('updates them while the app is open when another device deletes the workout', async () => {
  await withHistory(async ({ db }) => {
    const server = lastWriteWinsServer();

    const runner = createSyncRunner({
      db,
      userId: person,
      kinds: [workoutSyncKind],
      upload: server.upload,
      pull: server.pull,
      appVersion: '1.0.0',
      wakeUps: [],
    });

    const deletedElsewhere = (itemId: WorkoutId) =>
      server.edit({
        itemId,
        changedAt: 1,
        key: SyncKey.parse('01930000-0000-7000-8000-0000000000ff'),
        body: null,
      });

    try {
      deletedElsewhere(latest.id);
      await act(async () => {
        runner.kick();
        await runner.settled();
      });
      await waitFor(() =>
        expect(screen.getByText('PR 90, last time 90, 1 past')).toBeOnTheScreen(),
      );
    } finally {
      runner.stop();
    }
  });
});
