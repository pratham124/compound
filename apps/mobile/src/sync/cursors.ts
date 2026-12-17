import { SyncCursor, type UserId } from '@compound/contracts';
import { z } from 'zod';

import type { LocalDatabase } from '../localDatabase/migrations.ts';

const CursorRow = z.object({ cursor: SyncCursor });

/** The signed-in person's download cursors, one per kind; a kind with none downloads from the start. */
export function createCursors(db: LocalDatabase, userId: UserId) {
  return {
    async get(kind: string): Promise<SyncCursor | null> {
      const rows = await db.getAllAsync(
        'SELECT cursor FROM sync_cursors WHERE user_id = ? AND kind = ?',
        userId,
        kind,
      );

      return rows.length === 0 ? null : CursorRow.parse(rows[0]).cursor;
    },

    async clear(kind: string) {
      await db.runAsync('DELETE FROM sync_cursors WHERE user_id = ? AND kind = ?', userId, kind);
    },

    async set(kind: string, cursor: SyncCursor) {
      await db.runAsync(
        'INSERT INTO sync_cursors (user_id, kind, cursor) VALUES (?, ?, ?) ON CONFLICT(user_id, kind) DO UPDATE SET cursor = excluded.cursor',
        userId,
        kind,
        cursor,
      );
    },
  };
}
