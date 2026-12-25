import { UserId } from '@compound/contracts';

import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { openTestDatabase, temporaryWorkoutDatabase } from '../workout/workoutTestDatabase.ts';
import { CustomExercise } from './customExercise.ts';
import { createCustomExerciseStore } from './customExerciseStore.ts';

const ada = UserId.parse('00000000-0000-4000-8000-000000000001');
const grace = UserId.parse('00000000-0000-4000-8000-000000000002');

const landmine = CustomExercise.parse({
  id: '01930000-0000-7000-8000-000000000011',
  name: 'Landmine twist',
  primaryMuscle: 'abdominals',
  equipment: 'barbell',
});

it('keeps a custom exercise on the phone across a reopen, for its owner only', async () => {
  const disk = temporaryWorkoutDatabase();
  let opened = disk.open();

  try {
    await migrateLocalDatabase(opened.db);
    await createCustomExerciseStore(opened.db, ada).save(landmine);
    opened.native.close();
    opened = disk.open();
    await migrateLocalDatabase(opened.db);

    expect(await createCustomExerciseStore(opened.db, ada).list()).toEqual([landmine]);
    expect(await createCustomExerciseStore(opened.db, grace).list()).toEqual([]);
  } finally {
    opened.native.close();
    disk.remove();
  }
});

it('saves the same exercise again as one, and keeps the same id apart for two people', async () => {
  const { db, native } = openTestDatabase();

  const edited: CustomExercise = {
    id: landmine.id,
    name: 'Landmine press',
    primaryMuscle: 'shoulders',
    equipment: 'dumbbell',
  };

  try {
    await migrateLocalDatabase(db);
    await createCustomExerciseStore(db, ada).save(landmine);
    await createCustomExerciseStore(db, ada).save(edited);
    await createCustomExerciseStore(db, grace).save({ ...landmine, name: "Grace's twist" });

    expect(await createCustomExerciseStore(db, ada).list()).toEqual([edited]);
    expect(await createCustomExerciseStore(db, grace).list()).toEqual([
      { ...landmine, name: "Grace's twist" },
    ]);
  } finally {
    native.close();
  }
});

it('refuses a name over 60 characters, storing nothing', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const store = createCustomExerciseStore(db, ada);

    await expect(store.save({ ...landmine, name: 'a'.repeat(61) })).rejects.toThrow();
    expect(await store.list()).toEqual([]);
  } finally {
    native.close();
  }
});
