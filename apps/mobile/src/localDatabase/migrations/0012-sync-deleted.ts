import { SYNC_KIND_WORKOUT } from '@compound/contracts';

// Written out again rather than shared with the migrations before it, so their SQL can never change after they shipped.
function keyAt(t: string) {
  return `printf('%08x-%04x-7%03x-%x%03x-%012x', ${t} >> 16, ${t} & 65535, random() & 4095, 8 + (random() & 3), random() & 4095, random() & 281474976710655)`;
}

const NOW_MS = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";

// sync_deleted: per person, the items deleted here (from_server = 0) or on another device (1). A row is never removed,
// so nothing stores the item again. Adding one takes the item's own row, and every change to it still waiting to upload,
// in the same statement; one made here then queues the delete as the item's only change.
export const syncDeletedMigration = {
  name: '0012-sync-deleted',
  sql: `
    CREATE TABLE sync_deleted (
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      item_id TEXT NOT NULL,
      from_server INTEGER NOT NULL CHECK (from_server IN (0, 1)),
      PRIMARY KEY (user_id, kind, item_id)
    );
    CREATE TRIGGER sync_deleted_queues AFTER INSERT ON sync_deleted
    BEGIN
      DELETE FROM sync_outbox WHERE user_id = NEW.user_id AND kind = NEW.kind AND item_id = NEW.item_id;
      INSERT INTO sync_outbox (key, user_id, kind, item_id, changed_at)
        SELECT ${keyAt('now.t')}, NEW.user_id, NEW.kind, NEW.item_id, now.t FROM (SELECT ${NOW_MS} AS t) AS now WHERE NEW.from_server = 0;
    END;
    CREATE TRIGGER workout_deleted AFTER INSERT ON sync_deleted WHEN NEW.kind = '${SYNC_KIND_WORKOUT}'
    BEGIN
      DELETE FROM workouts WHERE user_id = NEW.user_id AND id = NEW.item_id;
    END;
  `,
};
