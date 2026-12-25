import type { UserId } from '@compound/contracts';
import { z } from 'zod';

import type { LocalDatabase } from '../localDatabase/migrations.ts';
import { CustomExercise } from './customExercise.ts';

export const StoredCustomExercise = z
  .object({
    id: z.string(),
    name: z.string(),
    primary_muscle: z.string(),
    equipment: z.string(),
  })
  .transform(({ primary_muscle, ...row }) => ({ ...row, primaryMuscle: primary_muscle }))
  .pipe(CustomExercise);

export function createCustomExerciseStore(db: LocalDatabase, userId: UserId) {
  /** This person's own exercises, oldest first. */
  async function list(): Promise<CustomExercise[]> {
    const rows = await db.getAllAsync(
      'SELECT id, name, primary_muscle, equipment FROM custom_exercises WHERE user_id = ? ORDER BY id',
      userId,
    );

    return z.array(StoredCustomExercise).parse(rows);
  }

  async function save(exercise: CustomExercise) {
    const { id, name, primaryMuscle, equipment } = CustomExercise.parse(exercise);

    await db.runAsync(
      `INSERT INTO custom_exercises (user_id, id, name, primary_muscle, equipment) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET name = excluded.name, primary_muscle = excluded.primary_muscle, equipment = excluded.equipment, from_server = 0`,
      userId,
      id,
      name,
      primaryMuscle,
      equipment,
    );
  }

  return { list, save };
}

export type CustomExerciseStore = ReturnType<typeof createCustomExerciseStore>;
