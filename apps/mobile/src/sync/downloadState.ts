import type { SyncKey, UserId } from '@compound/contracts';
import { z } from 'zod';

import type { LocalDatabase } from '../localDatabase/migrations.ts';
import type { NoNewerChangeHere } from './kinds.ts';

export type ItemChange = { kind: string; itemId: string; changedAt: number; key: SyncKey };

/** The change each item's copy on this phone is known to hold, per person. */
export function createHeldChanges(db: LocalDatabase, userId: UserId) {
  return {
    /** True unless the copy already holds this change or a newer one, compared by (changedAt, key) as the server does. */
    notHeld({ kind, itemId, changedAt, key }: ItemChange): NoNewerChangeHere {
      return {
        sql: 'NOT EXISTS (SELECT 1 FROM sync_held WHERE user_id = ? AND kind = ? AND item_id = ? AND (changed_at, key) >= (?, ?))',
        params: [userId, kind, itemId, changedAt, key],
      };
    },

    /**
     * Records the change unless the copy is already known to hold a newer one, or the item has an outbox row: an edit
     * made here since (between the store and this record, say) may rank below the change, so the record would be false.
     */
    async record({ kind, itemId, changedAt, key }: ItemChange) {
      await db.runAsync(
        `INSERT INTO sync_held (user_id, kind, item_id, changed_at, key)
          SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM sync_outbox WHERE user_id = ? AND kind = ? AND item_id = ?)
          ON CONFLICT(user_id, kind, item_id) DO UPDATE SET changed_at = excluded.changed_at, key = excluded.key
            WHERE (sync_held.changed_at, sync_held.key) < (excluded.changed_at, excluded.key)`,
        userId,
        kind,
        itemId,
        changedAt,
        key,
        userId,
        kind,
        itemId,
      );
    },
  };
}

const KindRow = z.object({ kind: z.string() });

/** Downloaded items this app version couldn't read, per person, kept until an updated app downloads their kind again. */
export function createUnreadable(db: LocalDatabase, userId: UserId) {
  return {
    async park({ kind, itemId, appVersion }: { kind: string; itemId: string; appVersion: string }) {
      await db.runAsync(
        'INSERT INTO sync_unreadable (user_id, kind, item_id, app_version) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, kind, item_id) DO UPDATE SET app_version = excluded.app_version',
        userId,
        kind,
        itemId,
        appVersion,
      );
    },

    /** The kinds holding an item another app version couldn't read; their parked items are let go, to be downloaded again. */
    async kindsToDownloadAgain(appVersion: string): Promise<string[]> {
      const rows = await db.getAllAsync(
        'SELECT DISTINCT kind FROM sync_unreadable WHERE user_id = ? AND app_version <> ?',
        userId,
        appVersion,
      );

      const kinds = z
        .array(KindRow)
        .parse(rows)
        .map((row) => row.kind);

      await db.runAsync(
        'DELETE FROM sync_unreadable WHERE user_id = ? AND app_version <> ?',
        userId,
        appVersion,
      );

      return kinds;
    },
  };
}

/** All the conditions, as one condition a kind's receive can put in its statement. */
export function allOf(...conditions: NoNewerChangeHere[]): NoNewerChangeHere {
  return {
    sql: conditions.map(({ sql }) => `(${sql})`).join(' AND '),
    params: conditions.flatMap(({ params }) => params),
  };
}
