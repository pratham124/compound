import type { UserId } from '@compound/contracts';

import type { LocalDatabase } from '../localDatabase/migrations.ts';
import type { NoNewerChangeHere } from './kinds.ts';

/** The items deleted on this phone or another device, per person (`0012-sync-deleted`). None ever comes back. */
export function createDeletedItems(db: LocalDatabase, userId: UserId) {
  return {
    /** True unless the item was deleted, for a download that was already on its way when it was. */
    notDeleted({ kind, itemId }: { kind: string; itemId: string }): NoNewerChangeHere {
      return {
        sql: 'NOT EXISTS (SELECT 1 FROM sync_deleted WHERE user_id = ? AND kind = ? AND item_id = ?)',
        params: [userId, kind, itemId],
      };
    },

    /** Stores another device's delete. Triggers take the item's copy here and any change to it still queued, however new: a delete wins over every edit. False when the item was already deleted here, such as this phone's own delete coming back. */
    async receive({ kind, itemId }: { kind: string; itemId: string }) {
      const { changes } = await db.runAsync(
        'INSERT INTO sync_deleted (user_id, kind, item_id, from_server) VALUES (?, ?, ?, 1) ON CONFLICT DO NOTHING',
        userId,
        kind,
        itemId,
      );

      return changes > 0;
    },
  };
}
