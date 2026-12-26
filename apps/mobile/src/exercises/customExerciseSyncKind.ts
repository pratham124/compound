import {
  bodyRejection,
  CustomExerciseBody,
  SYNC_KIND_CUSTOM_EXERCISE,
  type UserId,
} from '@compound/contracts';

import type { SyncKind } from '../sync/kinds.ts';
import { StoredCustomExercise } from './customExerciseStore.ts';

const receivedListeners = new Set<(userId: UserId) => void>();

/** Calls `listener` whenever a downloaded custom exercise is stored for an account, so the catalogue includes it without a restart. */
export function onCustomExerciseReceived(listener: (userId: UserId) => void) {
  receivedListeners.add(listener);

  return () => {
    receivedListeners.delete(listener);
  };
}

export const customExerciseSyncKind: SyncKind = {
  kind: SYNC_KIND_CUSTOM_EXERCISE,
  load: async (db, { userId, itemId }) => {
    const [row] = await db.getAllAsync(
      'SELECT id, name, primary_muscle, equipment FROM custom_exercises WHERE user_id = ? AND id = ?',
      userId,
      itemId,
    );

    if (row === undefined) {
      return { status: 'gone' };
    }

    const stored = StoredCustomExercise.safeParse(row);

    if (!stored.success) {
      return { status: 'invalid', reason: bodyRejection(stored.error) };
    }

    const { name, primaryMuscle, equipment } = stored.data;

    return { status: 'ready', body: { name, primaryMuscle, equipment } };
  },
  receive: async (db, { userId, itemId, body }, unlessNewerHere) => {
    const exercise = CustomExerciseBody.safeParse(body);

    if (!exercise.success) {
      return 'unreadable';
    }

    const { name, primaryMuscle, equipment } = exercise.data;

    const { changes } = await db.runAsync(
      `INSERT INTO custom_exercises (user_id, id, name, primary_muscle, equipment, from_server) SELECT ?, ?, ?, ?, ?, 1 WHERE ${unlessNewerHere.sql}
        ON CONFLICT(user_id, id) DO UPDATE SET name = excluded.name, primary_muscle = excluded.primary_muscle, equipment = excluded.equipment, from_server = 1`,
      userId,
      itemId,
      name,
      primaryMuscle,
      equipment,
      ...unlessNewerHere.params,
    );

    if (changes === 0) {
      return 'skipped';
    }

    for (const listener of receivedListeners) {
      listener(userId);
    }

    return 'stored';
  },
};
