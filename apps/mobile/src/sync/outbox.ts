import { SyncKey, type SyncRejection, type UserId } from '@compound/contracts';
import { z } from 'zod';

import type { LocalDatabase } from '../localDatabase/migrations.ts';
import type { NoNewerChangeHere } from './kinds.ts';

const OutboxRow = z
  .object({
    key: SyncKey,
    kind: z.string(),
    item_id: z.string(),
    changed_at: z.number().int(),
    deleted: z.number(),
  })
  .transform(({ key, kind, item_id, changed_at, deleted }) => ({
    key,
    kind,
    itemId: item_id,
    changedAt: changed_at,
    /** The item has been deleted, so the row uploads the delete. */
    deleted: deleted === 1,
  }));

export type OutboxRow = z.infer<typeof OutboxRow>;

/** The signed-in person's outbox. Every read and write is limited to their rows, so one person's changes can't upload under another's session. */
export function createOutbox(db: LocalDatabase, userId: UserId) {
  return {
    async pending(limit: number): Promise<OutboxRow[]> {
      const rows = await db.getAllAsync(
        `SELECT key, kind, item_id, changed_at,
          EXISTS (SELECT 1 FROM sync_deleted AS d WHERE d.user_id = o.user_id AND d.kind = o.kind AND d.item_id = o.item_id) AS deleted
        FROM sync_outbox AS o WHERE user_id = ? AND rejected_reason IS NULL ORDER BY key LIMIT ?`,
        userId,
        limit,
      );

      return z.array(OutboxRow).parse(rows);
    },

    async remove(key: SyncKey) {
      await db.runAsync('DELETE FROM sync_outbox WHERE user_id = ? AND key = ?', userId, key);
    },

    async reject(key: SyncKey, reason: SyncRejection, appVersion: string) {
      await db.runAsync(
        'UPDATE sync_outbox SET rejected_reason = ?, rejected_app_version = ? WHERE user_id = ? AND key = ?',
        reason,
        appVersion,
        userId,
        key,
      );
    },

    /**
     * Compares by (changedAt, key), as the server's claim does. A queued row equal to the received change is this phone's
     * own upload coming back before its answer did, so it counts too. A rejected row counts, since the server never took it,
     * except one rejected for its clock: its changedAt is ahead of real time, so it would outrank every honest edit.
     */
    noNewerChangeHere({
      kind,
      itemId,
      changedAt,
      key,
    }: {
      kind: string;
      itemId: string;
      changedAt: number;
      key: SyncKey;
    }): NoNewerChangeHere {
      return {
        sql: `NOT EXISTS (SELECT 1 FROM sync_outbox WHERE user_id = ? AND kind = ? AND item_id = ? AND (changed_at, key) >= (?, ?)
          AND (rejected_reason IS NULL OR rejected_reason <> 'clock'))`,
        params: [userId, kind, itemId, changedAt, key],
      };
    },

    /**
     * Once a download has replaced the item, a row rejected for its clock is dropped: retried after an update, its
     * stamp would by then be in the past and win over a later honest edit.
     */
    async removeClockRejectedForItem({ kind, itemId }: { kind: string; itemId: string }) {
      await db.runAsync(
        "DELETE FROM sync_outbox WHERE user_id = ? AND kind = ? AND item_id = ? AND rejected_reason = 'clock'",
        userId,
        kind,
        itemId,
      );
    },

    /** A new app version may fix what got a change rejected, so each rejected row is tried once more after an update. */
    async retryRejectedFromOtherVersions(appVersion: string) {
      await db.runAsync(
        'UPDATE sync_outbox SET rejected_reason = NULL, rejected_app_version = NULL WHERE user_id = ? AND rejected_app_version IS NOT NULL AND rejected_app_version <> ?',
        userId,
        appVersion,
      );
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
