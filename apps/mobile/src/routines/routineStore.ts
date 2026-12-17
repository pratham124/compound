import type { UserId } from '@compound/contracts';
import { z } from 'zod';

import type { LocalDatabase } from '../localDatabase/migrations.ts';
import { Routine } from './routine.ts';

const StoredRoutine = z.object({ body: z.string() });

export function createRoutineStore(db: LocalDatabase, userId: UserId) {
  /** This person's routines, oldest first: ids are UUIDv7, so they sort by when the routine was made. */
  async function list(): Promise<Routine[]> {
    const rows = await db.getAllAsync(
      'SELECT body FROM routines WHERE user_id = ? ORDER BY id',
      userId,
    );

    return z
      .array(StoredRoutine)
      .parse(rows)
      .map((row) => Routine.parse(JSON.parse(row.body)));
  }

  async function save(routine: Routine) {
    const valid = Routine.parse(routine);

    await db.runAsync(
      'INSERT INTO routines (id, user_id, body) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body, from_server = 0 WHERE routines.user_id = excluded.user_id',
      valid.id,
      userId,
      JSON.stringify(valid),
    );
  }

  return { list, save };
}

export type RoutineStore = ReturnType<typeof createRoutineStore>;
