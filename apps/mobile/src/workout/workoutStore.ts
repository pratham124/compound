import { Exercise, SYNC_KIND_WORKOUT, UserId } from '@compound/contracts';
import { z } from 'zod';

import type { Catalogue } from '../exercises/catalogue.ts';
import type { LocalDatabase } from '../localDatabase/migrations.ts';
import type { LastTime, LastTimes } from './lastTime.ts';
import { PastWorkout } from './pastWorkouts.ts';
import { personalRecords, type PersonalRecords } from './personalRecords.ts';
import { WeightUnit, Workout, type WorkoutId } from './workout.ts';

const StoredWorkout = z.object({ body: z.string() });

const LastTimeRow = z.object({ exerciseId: Exercise.shape.id, body: z.string().nullable() });

const RecordRow = z.object({
  exerciseId: Exercise.shape.id,
  weight: z.string(),
  reps: z.string(),
  unit: WeightUnit,
  finishedAt: z.number(),
});

const PastWorkoutRow = z.looseObject({
  exerciseIds: z.string(),
  routineDay: z.string().nullable(),
});

export function createWorkoutStore(db: LocalDatabase, userId: UserId) {
  async function active() {
    const rows = await db.getAllAsync(
      'SELECT body FROM workouts WHERE user_id = ? AND finished_at IS NULL',
      userId,
    );

    return rows.length === 0 ? null : Workout.parse(JSON.parse(StoredWorkout.parse(rows[0]).body));
  }

  async function byId(id: WorkoutId) {
    const rows = await db.getAllAsync(
      'SELECT body FROM workouts WHERE user_id = ? AND id = ?',
      userId,
      id,
    );

    return rows.length === 0 ? null : Workout.parse(JSON.parse(StoredWorkout.parse(rows[0]).body));
  }

  async function save(workout: Workout) {
    await db.runAsync(
      'INSERT INTO workouts (id, user_id, finished_at, body) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET finished_at = excluded.finished_at, body = excluded.body, from_server = 0 WHERE workouts.user_id = excluded.user_id',
      workout.id,
      userId,
      workout.finishedAt,
      JSON.stringify(workout),
    );
  }

  /** Replaces a finished workout; false when this person no longer has it, because an edit never brings a deleted one back. */
  async function replaceFinished(workout: Workout & { finishedAt: number }) {
    const { changes } = await db.runAsync(
      'UPDATE workouts SET finished_at = ?, body = ?, from_server = 0 WHERE user_id = ? AND id = ? AND finished_at IS NOT NULL',
      workout.finishedAt,
      JSON.stringify(workout),
      userId,
      workout.id,
    );

    return changes > 0;
  }

  /** Deletes a finished workout for good and queues the delete, in one statement (the triggers of `0012-sync-deleted`). Does nothing when it's already gone. */
  async function removeFinished(id: WorkoutId) {
    await db.runAsync(
      `INSERT INTO sync_deleted (user_id, kind, item_id, from_server)
        SELECT user_id, ?, id, 0 FROM workouts WHERE user_id = ? AND id = ? AND finished_at IS NOT NULL`,
      SYNC_KIND_WORKOUT,
      userId,
      id,
    );
  }

  /** For each exercise, its ticked sets from the newest finished workout that has any. One statement for all of them. */
  async function lastTimes(exerciseIds: readonly Exercise['id'][]): Promise<LastTimes> {
    const rows = await db.getAllAsync(
      `SELECT wanted.value AS exerciseId, (
        SELECT w.body FROM workouts AS w WHERE w.user_id = ? AND w.finished_at IS NOT NULL AND EXISTS (
          SELECT 1 FROM json_each(w.body, '$.exercises') AS e, json_each(e.value, '$.sets') AS s
          WHERE json_extract(e.value, '$.exerciseId') = wanted.value AND json_extract(s.value, '$.done') = 1
        ) ORDER BY w.finished_at DESC, w.id DESC LIMIT 1
      ) AS body FROM json_each(?) AS wanted`,
      userId,
      JSON.stringify(exerciseIds),
    );

    const found = new Map<Exercise['id'], LastTime>();

    for (const row of z.array(LastTimeRow).parse(rows)) {
      if (row.body === null) {
        continue;
      }

      const workout = Workout.parse(JSON.parse(row.body));

      const [first, ...rest] = workout.exercises
        .filter((exercise) => exercise.exerciseId === row.exerciseId)
        .flatMap((exercise) => exercise.sets.filter((set) => set.done));

      if (first !== undefined && workout.finishedAt !== null) {
        found.set(row.exerciseId, { finishedAt: workout.finishedAt, sets: [first, ...rest] });
      }
    }

    return found;
  }

  /** Every exercise's PRs, from the ticked sets of this person's finished workouts. */
  async function records(catalogue?: Catalogue): Promise<PersonalRecords> {
    const rows = await db.getAllAsync(
      `SELECT json_extract(e.value, '$.exerciseId') AS exerciseId, json_extract(s.value, '$.weight') AS weight,
        json_extract(s.value, '$.reps') AS reps, json_extract(s.value, '$.unit') AS unit, w.finished_at AS finishedAt
      FROM workouts AS w, json_each(w.body, '$.exercises') AS e, json_each(e.value, '$.sets') AS s
      WHERE w.user_id = ? AND w.finished_at IS NOT NULL AND json_extract(s.value, '$.done') = 1`,
      userId,
    );

    return personalRecords(z.array(RecordRow).parse(rows), catalogue);
  }

  /** Every finished workout without its sets, by when it started, newest first. */
  async function past(): Promise<PastWorkout[]> {
    const rows = await db.getAllAsync(
      `SELECT w.id AS id, json_extract(w.body, '$.startedAt') AS startedAt, w.finished_at AS finishedAt,
        json_extract(w.body, '$.routineDay') AS routineDay,
        (SELECT json_group_array(json_extract(e.value, '$.exerciseId')) FROM json_each(w.body, '$.exercises') AS e) AS exerciseIds
      FROM workouts AS w WHERE w.user_id = ? AND w.finished_at IS NOT NULL ORDER BY startedAt DESC, w.id DESC`,
      userId,
    );

    return z
      .array(PastWorkoutRow)
      .parse(rows)
      .map((row) =>
        PastWorkout.parse({
          ...row,
          routineDay: row.routineDay === null ? null : JSON.parse(row.routineDay),
          exerciseIds: JSON.parse(row.exerciseIds),
        }),
      );
  }

  async function unit() {
    return (await preference()).unit;
  }

  async function preference() {
    const rows = await db.getAllAsync(
      'SELECT unit, revision FROM workout_preferences WHERE user_id = ?',
      userId,
    );

    return rows.length === 0
      ? { unit: WeightUnit.parse('kg'), revision: 0 }
      : z.object({ unit: WeightUnit, revision: z.number().int().nonnegative() }).parse(rows[0]);
  }

  async function refreshUnit(unit: WeightUnit, revision: number) {
    await db.runAsync(
      'INSERT INTO workout_preferences (user_id, unit, revision) VALUES (?, ?, 1) ON CONFLICT(user_id) DO UPDATE SET unit = excluded.unit, revision = workout_preferences.revision + 1 WHERE workout_preferences.revision = ?',
      userId,
      unit,
      revision,
    );

    return await preference();
  }

  async function saveUnit(unit: WeightUnit) {
    await db.runAsync(
      'INSERT INTO workout_preferences (user_id, unit, revision) VALUES (?, ?, 1) ON CONFLICT(user_id) DO UPDATE SET unit = excluded.unit, revision = workout_preferences.revision + 1',
      userId,
      unit,
    );
  }

  return {
    active,
    byId,
    save,
    replaceFinished,
    removeFinished,
    lastTimes,
    records,
    past,
    unit,
    saveUnit,
    preference,
    refreshUnit,
  };
}

export type WorkoutStore = ReturnType<typeof createWorkoutStore>;
