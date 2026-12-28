import { bodyRejection, RoutineBody, SYNC_KIND_ROUTINE, type UserId } from '@compound/contracts';
import { z } from 'zod';

import type { SyncKind } from '../sync/kinds.ts';
import { Routine } from './routine.ts';

const StoredRow = z.object({ body: z.string() });
const receivedListeners = new Set<(userId: UserId) => void>();

/** Calls `listener` whenever a downloaded routine is stored for an account, so the routines list reloads without a restart. */
export function onRoutineReceived(listener: (userId: UserId) => void) {
  receivedListeners.add(listener);

  return () => {
    receivedListeners.delete(listener);
  };
}

function storedRoutine(body: string): Routine | null {
  try {
    const routine = Routine.safeParse(JSON.parse(body));

    return routine.success ? routine.data : null;
  } catch {
    return null;
  }
}

export const routineSyncKind: SyncKind = {
  kind: SYNC_KIND_ROUTINE,
  load: async (db, { userId, itemId }) => {
    const rows = await db.getAllAsync(
      'SELECT body FROM routines WHERE user_id = ? AND id = ?',
      userId,
      itemId,
    );

    if (rows.length === 0) {
      return { status: 'gone' };
    }

    const row = StoredRow.safeParse(rows[0]);
    const routine = row.success ? storedRoutine(row.data.body) : null;

    if (routine === null) {
      return { status: 'invalid', reason: 'invalid-body' };
    }

    const body = RoutineBody.safeParse({
      name: routine.name,
      currentSince: routine.currentSince,
      days: routine.days,
    });

    return body.success
      ? { status: 'ready', body: body.data }
      : { status: 'invalid', reason: bodyRejection(body.error) };
  },
  receive: async (db, { userId, itemId, body }, unlessNewerHere) => {
    const parsed = RoutineBody.safeParse(body);
    const routine = parsed.success ? Routine.safeParse({ id: itemId, ...parsed.data }) : null;

    if (routine === null || !routine.success) {
      return 'unreadable';
    }

    const { changes } = await db.runAsync(
      `INSERT INTO routines (id, user_id, body, from_server) SELECT ?, ?, ?, 1 WHERE ${unlessNewerHere.sql}
        ON CONFLICT(id) DO UPDATE SET body = excluded.body, from_server = 1 WHERE routines.user_id = excluded.user_id`,
      routine.data.id,
      userId,
      JSON.stringify(routine.data),
      ...unlessNewerHere.params,
    );

    if (changes > 0) {
      for (const listener of receivedListeners) {
        listener(userId);
      }

      return 'stored';
    }

    return 'skipped';
  },
};
