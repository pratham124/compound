import { Exercise, UserId } from '@compound/contracts';

import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { temporaryWorkoutDatabase } from '../workout/workoutTestDatabase.ts';
import { MAX_DAYS, Routine } from './routine.ts';
import { createRoutineStore } from './routineStore.ts';

const ada = UserId.parse('00000000-0000-4000-8000-000000000001');
const grace = UserId.parse('00000000-0000-4000-8000-000000000002');

function routine(id: string, name: string) {
  return Routine.parse({
    id,
    name,
    days: [
      {
        id: `${id.slice(0, -1)}a`,
        name: 'Push',
        exercises: [
          {
            id: `${id.slice(0, -1)}b`,
            exerciseId: Exercise.shape.id.parse('Barbell_Squat'),
            sets: 5,
            reps: 5,
          },
        ],
      },
    ],
  });
}

it('keeps a saved routine on the phone across a reopen, listed for its owner only, oldest first', async () => {
  const disk = temporaryWorkoutDatabase();
  let opened = disk.open();

  try {
    await migrateLocalDatabase(opened.db);
    const upper = routine('00000000-0000-7000-8000-000000000011', 'Upper/lower');
    const legs = routine('00000000-0000-7000-8000-000000000021', 'Easy legs');

    await createRoutineStore(opened.db, ada).save(upper);
    await createRoutineStore(opened.db, ada).save(legs);
    await createRoutineStore(opened.db, grace).save(
      routine('00000000-0000-7000-8000-000000000031', "Grace's"),
    );
    opened.native.close();
    opened = disk.open();
    await migrateLocalDatabase(opened.db);

    expect(await createRoutineStore(opened.db, ada).list()).toEqual([upper, legs]);
  } finally {
    opened.native.close();
    disk.remove();
  }
});

it('still lists a routine saved before one could be made current', async () => {
  const disk = temporaryWorkoutDatabase();
  const { db, native } = disk.open();

  try {
    await migrateLocalDatabase(db);
    const saved = routine('00000000-0000-7000-8000-000000000011', 'Upper/lower');
    const { currentSince: _added, ...before } = saved;

    await db.runAsync(
      'INSERT INTO routines (id, user_id, body) VALUES (?, ?, ?)',
      saved.id,
      ada,
      JSON.stringify(before),
    );

    expect(await createRoutineStore(db, ada).list()).toEqual([{ ...before, currentSince: null }]);
  } finally {
    native.close();
    disk.remove();
  }
});

it('replaces a routine saved again under the same id, and never one belonging to someone else', async () => {
  const disk = temporaryWorkoutDatabase();
  const { db, native } = disk.open();

  try {
    await migrateLocalDatabase(db);
    const original = routine('00000000-0000-7000-8000-000000000011', 'Upper/lower');

    await createRoutineStore(db, ada).save(original);
    await createRoutineStore(db, ada).save({ ...original, name: 'Upper/lower, block 2' });
    await createRoutineStore(db, grace).save({ ...original, name: 'Taken over' });

    expect((await createRoutineStore(db, ada).list()).map((saved) => saved.name)).toEqual([
      'Upper/lower, block 2',
    ]);
    expect(await createRoutineStore(db, grace).list()).toEqual([]);
  } finally {
    native.close();
    disk.remove();
  }
});

it('refuses saving a routine that breaks the schema so list can never be bricked', async () => {
  const disk = temporaryWorkoutDatabase();
  const { db, native } = disk.open();

  try {
    await migrateLocalDatabase(db);
    const store = createRoutineStore(db, ada);
    const valid = routine('00000000-0000-7000-8000-000000000011', 'Upper/lower');
    const [day] = valid.days;

    if (day === undefined) {
      throw new Error('expected fixture day');
    }

    await store.save(valid);

    const tooManyDays: Routine = {
      ...valid,
      days: Array.from({ length: MAX_DAYS + 1 }, () => day),
    };

    await expect(store.save(tooManyDays)).rejects.toThrow();
    expect(await store.list()).toEqual([valid]);
  } finally {
    native.close();
    disk.remove();
  }
});
