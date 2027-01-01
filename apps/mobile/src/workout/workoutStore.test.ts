import { Exercise, UserId } from '@compound/contracts';

import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { RoutineDay, RoutineId } from '../routines/routine.ts';
import { Workout, WorkoutId, WorkoutRoutineDay } from './workout.ts';
import { workoutFromDay } from './workoutFromDay.ts';
import { mostRepsOf, weightsOf } from './personalRecords.ts';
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
      { name: '0011-custom-exercises' },
      { name: '0012-sync-deleted' },
      { name: '0013-health-sync' },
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

describe('personal records', () => {
  function finished(
    id: string,
    finishedAt: number | null,
    sets: { weight: string; reps: string; unit?: 'kg' | 'lb'; done?: boolean }[],
    exerciseId = 'Pushups',
  ) {
    return Workout.parse({
      id: `00000000-0000-4000-8000-0000000002${id}`,
      startedAt: 1000,
      finishedAt,
      exercises: [
        {
          id: `00000000-0000-4000-8000-0000000003${id}`,
          exerciseId,
          sets: sets.map((set, index) => ({
            id: `00000000-0000-4000-8000-000000004${id}${index}`,
            unit: 'kg',
            done: true,
            ...set,
          })),
        },
      ],
    });
  }

  it("reads a body-only exercise's most reps from ticked sets with no weight, never from unticked ones", async () => {
    const { native, db } = openTestDatabase();

    try {
      await migrateLocalDatabase(db);
      const store = createWorkoutStore(db, person);

      await store.save(
        finished('20', 5000, [
          { weight: '', reps: '20' },
          { weight: '0', reps: '18' },
          { weight: '', reps: '30', done: false },
        ]),
      );

      expect(mostRepsOf((await store.records()).get(Exercise.shape.id.parse('Pushups')))).toEqual({
        kind: 'reps',
        reps: 20,
        finishedAt: 5000,
      });
    } finally {
      native.close();
    }
  });

  it("reads them from this person's ticked sets in finished workouts only", async () => {
    const { native, db } = openTestDatabase();

    try {
      await migrateLocalDatabase(db);
      const store = createWorkoutStore(db, person);

      await store.save(
        finished('10', 5000, [
          { weight: '20', reps: '5' },
          { weight: '40', reps: '5', done: false },
        ]),
      );
      await store.save(finished('11', 6000, [{ weight: '50', reps: '8', unit: 'lb' }], 'Squats'));
      await store.save(finished('12', null, [{ weight: '30', reps: '5' }]));
      await createWorkoutStore(db, other).save(finished('13', 7000, [{ weight: '60', reps: '5' }]));

      const records = await store.records();

      const shown = Object.fromEntries(
        [...records].map(([id, exercise]) => [
          id,
          [...(weightsOf(exercise)?.byReps.values() ?? [])].map(
            (record) => `${record.weight} ${record.unit} × ${record.reps} on ${record.finishedAt}`,
          ),
        ]),
      );

      expect(shown).toEqual({ Pushups: ['20 kg × 5 on 5000'], Squats: ['50 lb × 8 on 6000'] });
    } finally {
      native.close();
    }
  });
});

it("lists this person's finished workouts by when they started, newest first, with their exercises in order", async () => {
  const { native, db } = openTestDatabase();

  const logged = (suffix: string, times: { startedAt: number; finishedAt: number | null }) =>
    Workout.parse({
      id: `00000000-0000-4000-8000-0000000000${suffix}`,
      ...times,
      exercises: [
        { id: `00000000-0000-4000-8000-0000000001${suffix}`, exerciseId: 'Pushups', sets: [] },
        { id: `00000000-0000-4000-8000-0000000002${suffix}`, exerciseId: 'Pullups', sets: [] },
      ],
    });

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);

    const routineDay = WorkoutRoutineDay.parse({
      routineId: '00000000-0000-7000-8000-000000000031',
      dayId: '00000000-0000-7000-8000-000000000032',
      routineName: 'Upper/lower',
      dayName: 'Upper',
    });

    await store.save({ ...logged('20', { startedAt: 1000, finishedAt: 9000 }), routineDay });
    await store.save({ ...logged('21', { startedAt: 3000, finishedAt: 4000 }), exercises: [] });
    await store.save(logged('22', { startedAt: 5000, finishedAt: null }));
    await createWorkoutStore(db, other).save(logged('23', { startedAt: 2000, finishedAt: 2500 }));

    expect(await store.past()).toEqual([
      {
        id: '00000000-0000-4000-8000-000000000021',
        startedAt: 3000,
        finishedAt: 4000,
        routineDay: null,
        exerciseIds: [],
      },
      {
        id: '00000000-0000-4000-8000-000000000020',
        startedAt: 1000,
        finishedAt: 9000,
        routineDay,
        exerciseIds: ['Pushups', 'Pullups'],
      },
    ]);
  } finally {
    native.close();
  }
});

it('still reads a workout saved before its routine day was kept, as one with none', async () => {
  const { native, db } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const finished = { ...workout, finishedAt: 6000 };
    const { routineDay: _added, ...before } = finished;

    await db.runAsync(
      'INSERT INTO workouts (id, user_id, finished_at, body) VALUES (?, ?, ?, ?)',
      workout.id,
      person,
      6000,
      JSON.stringify(before),
    );
    const store = createWorkoutStore(db, person);

    expect((await store.past()).map((past) => past.routineDay)).toEqual([null]);
    expect(await store.byId(workout.id)).toEqual({ ...before, routineDay: null });
  } finally {
    native.close();
  }
});

it('counts only the ticked sets of a workout started from a routine day, never its untouched targets', async () => {
  const { native, db } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const store = createWorkoutStore(db, person);

    const day = RoutineDay.parse({
      id: '00000000-0000-7000-8000-000000000301',
      name: 'Push',
      exercises: [
        { id: '00000000-0000-7000-8000-000000000302', exerciseId: 'Pushups', sets: 3, reps: 8 },
      ],
    });

    let n = 400;

    const started = workoutFromDay({
      id: WorkoutId.parse('00000000-0000-7000-8000-000000000399'),
      startedAt: 1000,
      routine: { id: RoutineId.parse('00000000-0000-7000-8000-000000000300'), name: 'Push pull' },
      day,
      unit: 'kg',
      newId: () => `00000000-0000-7000-8000-000000000${n++}`,
    });

    const [exercise] = started.exercises;

    if (exercise === undefined) {
      throw new Error('The day has an exercise');
    }

    // Set 1 is logged; set 2 has a weight typed but is never ticked; set 3 is the target as it came.
    const logged = exercise.sets.map((set, index) =>
      index === 0
        ? { ...set, weight: '20', done: true }
        : index === 1
          ? { ...set, weight: '90' }
          : set,
    );

    await store.save({ ...started, finishedAt: 6000, exercises: [{ ...exercise, sets: logged }] });

    const records = await store.records();

    expect(
      [...(weightsOf(records.get(Exercise.shape.id.parse('Pushups')))?.byReps.values() ?? [])].map(
        (record) => `${record.weight} × ${record.reps}`,
      ),
    ).toEqual(['20 × 8']);
    expect(mostRepsOf(records.get(Exercise.shape.id.parse('Pushups')))).toBeNull();
  } finally {
    native.close();
  }
});

describe('changing a finished workout', () => {
  const finished = { ...workout, finishedAt: 6000 };

  const outbox = (native: ReturnType<typeof openTestDatabase>['native']) =>
    native.prepare('SELECT user_id, item_id FROM sync_outbox').all();

  it('deletes it with every change still waiting to upload, leaving the delete as the only one queued', async () => {
    const { native, db } = openTestDatabase();

    try {
      await migrateLocalDatabase(db);
      const store = createWorkoutStore(db, person);

      await store.save(finished);
      await store.replaceFinished({ ...finished, exercises: [] });
      expect(outbox(native)).toHaveLength(2);

      await store.removeFinished(workout.id);
      await store.removeFinished(workout.id);

      expect(await store.byId(workout.id)).toBeNull();
      expect(outbox(native)).toEqual([{ user_id: person, item_id: workout.id }]);
    } finally {
      native.close();
    }
  });

  it('never brings a deleted one back by saving an edit that was still open', async () => {
    const { native, db } = openTestDatabase();

    try {
      await migrateLocalDatabase(db);
      const store = createWorkoutStore(db, person);

      await store.save(finished);
      expect(await store.replaceFinished(finished)).toBe(true);
      await store.removeFinished(workout.id);

      expect(await store.replaceFinished(finished)).toBe(false);
      expect(await store.past()).toEqual([]);
    } finally {
      native.close();
    }
  });

  it("leaves another person's workout and one still in progress alone", async () => {
    const { native, db } = openTestDatabase();

    try {
      await migrateLocalDatabase(db);
      await createWorkoutStore(db, person).save(finished);
      const theirs = createWorkoutStore(db, other);

      expect(await theirs.replaceFinished({ ...finished, exercises: [] })).toBe(false);
      await theirs.removeFinished(workout.id);
      expect(await createWorkoutStore(db, person).byId(workout.id)).toEqual(finished);

      const inProgress = {
        ...workout,
        id: WorkoutId.parse('00000000-0000-4000-8000-000000000099'),
      };

      await theirs.save(inProgress);
      expect(await theirs.replaceFinished({ ...inProgress, finishedAt: 9000 })).toBe(false);
      await theirs.removeFinished(inProgress.id);
      expect(await theirs.active()).toEqual(inProgress);
    } finally {
      native.close();
    }
  });
});
