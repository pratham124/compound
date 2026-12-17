import { Exercise, UserId } from '@compound/contracts';

import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { Workout } from './workout.ts';
import { createWorkoutStore } from './workoutStore.ts';
import { openTestDatabase } from './workoutTestDatabase.ts';

const person = UserId.parse('00000000-0000-4000-8000-000000000001');
const other = UserId.parse('00000000-0000-4000-8000-000000000002');

const workout = Workout.parse({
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
          weight: '',
          unit: 'lb',
          done: true,
        },
      ],
    },
  ],
});

it('persists an account-owned weightless workout, restores its draft and atomically finishes it', async () => {
  const { native, db } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const first = createWorkoutStore(db, person);

    await first.save(workout);
    const reopened = createWorkoutStore(db, person);

    expect(await reopened.active()).toEqual(workout);
    expect(await createWorkoutStore(db, other).active()).toBeNull();
    expect(await createWorkoutStore(db, other).byId(workout.id)).toBeNull();
    const finished = { ...workout, finishedAt: 6000 };

    await reopened.save(finished);
    expect(await reopened.active()).toBeNull();
    expect(await createWorkoutStore(db, person).byId(workout.id)).toEqual(finished);
  } finally {
    native.close();
  }
});

it('applies each named migration once, and rolls back a failed later migration', async () => {
  const { native, db } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    await migrateLocalDatabase(db);
    await expect(
      migrateLocalDatabase(db, [
        { name: 'later', sql: 'CREATE TABLE later (id TEXT); INVALID SQL;' },
      ]),
    ).rejects.toThrow();
    expect(native.prepare("SELECT name FROM sqlite_master WHERE name = 'later'").all()).toEqual([]);
    await migrateLocalDatabase(db, [{ name: 'later', sql: 'CREATE TABLE later (id TEXT);' }]);
    expect(native.prepare('SELECT name FROM local_migrations ORDER BY name').all()).toEqual([
      { name: '0001-workouts' },
      { name: '0002-workout-preference-revision' },
      { name: '0003-sync-outbox' },
      { name: '0004-workout-sync' },
      { name: '0005-sync-cursors' },
      { name: '0006-workout-download' },
      { name: '0007-sync-download-state' },
      { name: '0008-workouts-finished-index' },
      { name: '0009-routines' },
      { name: '0010-routine-sync' },
      { name: 'later' },
    ]);
  } finally {
    native.close();
  }
});

it('remembers display units per person after the store is recreated', async () => {
  const { native, db } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    await createWorkoutStore(db, person).saveUnit('lb');
    expect(await createWorkoutStore(db, person).unit()).toBe('lb');
    expect(await createWorkoutStore(db, other).unit()).toBe('kg');
  } finally {
    native.close();
  }
});

describe('last time for an exercise', () => {
  type LoggedSet = { weight: string; reps: string; done: boolean };

  function workoutWith({
    id,
    finishedAt,
    exercises,
  }: {
    id: string;
    finishedAt: number | null;
    exercises: Record<string, LoggedSet[]>;
  }) {
    return Workout.parse({
      id: `00000000-0000-4000-8000-0000000001${id}`,
      startedAt: 1000,
      finishedAt,
      exercises: Object.entries(exercises).map(([exerciseId, sets], position) => ({
        id: `00000000-0000-4000-8000-000000000${position}${id}`,
        exerciseId,
        sets: sets.map((set, index) => ({
          id: `00000000-0000-4000-8000-0000000${position}${id}${String(index).padStart(2, '0')}`,
          unit: 'kg',
          ...set,
        })),
      })),
    });
  }

  const exerciseIds = ['Pushups', 'Squats', 'Dips', 'Lunges', 'Rows'].map((id) =>
    Exercise.shape.id.parse(id),
  );

  it("takes each exercise's ticked sets from the most recent finished workout that has it, and has nothing for one never finished", async () => {
    const { native, db } = openTestDatabase();

    try {
      await migrateLocalDatabase(db);
      const store = createWorkoutStore(db, person);

      await store.save(
        workoutWith({
          id: '10',
          finishedAt: 5000,
          exercises: { Pushups: [{ weight: '10', reps: '5', done: true }] },
        }),
      );
      await store.save(
        workoutWith({
          id: '11',
          finishedAt: 9000,
          exercises: {
            Squats: [{ weight: '60', reps: '5', done: true }],
            Pushups: [
              { weight: '20', reps: '6', done: true },
              { weight: '25', reps: '4', done: false },
              { weight: '20', reps: '5', done: true },
            ],
          },
        }),
      );
      await store.save(
        workoutWith({
          id: '12',
          finishedAt: 7000,
          exercises: { Pushups: [{ weight: '15', reps: '5', done: true }] },
        }),
      );
      await store.save(
        workoutWith({
          id: '13',
          finishedAt: 9500,
          exercises: { Pushups: [{ weight: '30', reps: '3', done: false }] },
        }),
      );
      await store.save(
        workoutWith({
          id: '14',
          finishedAt: null,
          exercises: { Lunges: [{ weight: '40', reps: '2', done: true }] },
        }),
      );
      await createWorkoutStore(db, other).save(
        workoutWith({
          id: '15',
          finishedAt: 9900,
          exercises: { Pushups: [{ weight: '50', reps: '1', done: true }] },
        }),
      );
      await store.save(
        workoutWith({
          id: '16',
          finishedAt: 9800,
          exercises: { Dips: [{ weight: '', reps: '12', done: true }] },
        }),
      );

      const lastTimes = await store.lastTimes(exerciseIds);

      const shown = Object.fromEntries(
        [...lastTimes].map(([id, { finishedAt, sets }]) => [
          id,
          { finishedAt, sets: sets.map((set) => `${set.weight}×${set.reps}`) },
        ]),
      );

      expect(shown).toEqual({
        Pushups: { finishedAt: 9000, sets: ['20×6', '20×5'] },
        Squats: { finishedAt: 9000, sets: ['60×5'] },
        Dips: { finishedAt: 9800, sets: ['×12'] },
      });
    } finally {
      native.close();
    }
  });

  it('excludes unfinished workouts in the SQL query itself, not only in JS', async () => {
    const { native, db } = openTestDatabase();

    try {
      await migrateLocalDatabase(db);

      const unfinished = workoutWith({
        id: '14',
        finishedAt: null,
        exercises: { Lunges: [{ weight: '40', reps: '2', done: true }] },
      });

      const returnedRows: unknown[] = [];

      const observedDb: typeof db = {
        ...db,
        async getAllAsync(sql, ...params) {
          const rows = await db.getAllAsync(sql, ...params);

          returnedRows.push(...rows);

          return rows;
        },
      };

      const store = createWorkoutStore(observedDb, person);

      await store.save(unfinished);
      expect(await store.lastTimes([Exercise.shape.id.parse('Lunges')])).toEqual(new Map());
      expect(JSON.stringify(returnedRows)).not.toContain(unfinished.id);
    } finally {
      native.close();
    }
  });
});
