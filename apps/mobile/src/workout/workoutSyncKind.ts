import { bodyRejection, SYNC_KIND_WORKOUT, WorkoutBody, type UserId } from '@compound/contracts';
import { z } from 'zod';

import type { SyncKind } from '../sync/kinds.ts';
import { setWeight, validSet, Workout } from './workout.ts';

/** What the server keeps of a finished workout: every exercise, and only the sets that were ticked and are still valid. */
export function workoutBody(workout: Workout & { finishedAt: number }) {
  return WorkoutBody.safeParse({
    startedAt: workout.startedAt,
    finishedAt: workout.finishedAt,
    routineDay: workout.routineDay,
    exercises: workout.exercises.map((exercise) => ({
      id: exercise.id,
      exerciseId: exercise.exerciseId,
      sets: exercise.sets
        .filter((set) => set.done && validSet(set))
        .map((set) => ({
          id: set.id,
          reps: Number(set.reps),
          weight: setWeight(set),
          unit: set.unit,
        })),
    })),
  });
}

const StoredRow = z.object({ body: z.string() });

function storedWorkout(body: string): Workout | null {
  try {
    const workout = Workout.safeParse(JSON.parse(body));

    return workout.success ? workout.data : null;
  } catch {
    return null;
  }
}

/** A finished workout from the server as the logger stores it: every set it kept was ticked. */
export function downloadedWorkout(itemId: string, body: WorkoutBody) {
  return Workout.safeParse({
    id: itemId,
    startedAt: body.startedAt,
    finishedAt: body.finishedAt,
    routineDay: body.routineDay,
    exercises: body.exercises.map((exercise) => ({
      id: exercise.id,
      exerciseId: exercise.exerciseId,
      sets: exercise.sets.map((set) => ({
        id: set.id,
        reps: String(set.reps),
        weight: set.weight === null ? '' : String(set.weight),
        unit: set.unit,
        done: true,
      })),
    })),
  });
}

// A workout in progress on this phone is never replaced: it hasn't been finished, so nothing has queued it yet.
function receiveUnless(condition: string) {
  return `INSERT INTO workouts (id, user_id, finished_at, body, from_server)
    SELECT ?, ?, ?, ?, 1 WHERE ${condition}
    ON CONFLICT(id) DO UPDATE SET finished_at = excluded.finished_at, body = excluded.body, from_server = 1
      WHERE workouts.user_id = excluded.user_id AND workouts.finished_at IS NOT NULL`;
}

const downloadedListeners = new Set<(userId: UserId) => void>();

/** Calls `listener` whenever a download has stored or deleted workouts for an account. Returns its unsubscribe. */
export function onWorkoutsDownloaded(listener: (userId: UserId) => void) {
  downloadedListeners.add(listener);

  return () => {
    downloadedListeners.delete(listener);
  };
}

export const workoutSyncKind: SyncKind = {
  kind: SYNC_KIND_WORKOUT,
  onDownloaded: (userId) => {
    for (const listener of downloadedListeners) {
      listener(userId);
    }
  },
  load: async (db, { userId, itemId }) => {
    const rows = await db.getAllAsync(
      'SELECT body FROM workouts WHERE user_id = ? AND id = ? AND finished_at IS NOT NULL',
      userId,
      itemId,
    );

    if (rows.length === 0) {
      return { status: 'gone' };
    }

    const row = StoredRow.safeParse(rows[0]);
    const workout = row.success ? storedWorkout(row.data.body) : null;

    if (workout === null || workout.finishedAt === null) {
      return { status: 'invalid', reason: 'invalid-body' };
    }

    const body = workoutBody({ ...workout, finishedAt: workout.finishedAt });

    return body.success
      ? { status: 'ready', body: body.data }
      : { status: 'invalid', reason: bodyRejection(body.error) };
  },
  receive: async (db, { userId, itemId, body }, unlessNewerHere) => {
    const parsed = WorkoutBody.safeParse(body);

    if (!parsed.success) {
      return 'unreadable';
    }

    const workout = downloadedWorkout(itemId, parsed.data);

    if (!workout.success) {
      return 'unreadable';
    }

    // The same workout this copy would upload: it already holds this change, and it keeps the unticked sets and typed
    // weights the server's copy drops. This catches workouts uploaded before sync_held recorded what each copy holds.
    const rows = await db.getAllAsync(
      'SELECT body FROM workouts WHERE user_id = ? AND id = ? AND finished_at IS NOT NULL',
      userId,
      itemId,
    );

    const row = StoredRow.safeParse(rows[0]);
    const here = row.success ? storedWorkout(row.data.body) : null;

    const hereUploads =
      here === null || here.finishedAt === null
        ? null
        : workoutBody({ ...here, finishedAt: here.finishedAt });

    if (
      hereUploads !== null &&
      hereUploads.success &&
      JSON.stringify(hereUploads.data) === JSON.stringify(parsed.data)
    ) {
      return 'stored';
    }

    const { changes } = await db.runAsync(
      receiveUnless(unlessNewerHere.sql),
      workout.data.id,
      userId,
      workout.data.finishedAt,
      JSON.stringify(workout.data),
      ...unlessNewerHere.params,
    );

    return changes > 0 ? 'stored' : 'skipped';
  },
};
