import { SYNC_KIND_ROUTINE } from '@compound/contracts';

// Written out again rather than shared with 0004 and 0006, so their SQL can never change after they shipped.
function keyAt(t: string) {
  return `printf('%08x-%04x-7%03x-%x%03x-%012x', ${t} >> 16, ${t} & 65535, random() & 4095, 8 + (random() & 3), random() & 4095, random() & 281474976710655)`;
}

const NOW_MS = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";

function enqueueSaved(event: 'INSERT' | 'UPDATE') {
  return `
    CREATE TRIGGER routine_saved_${event.toLowerCase()} AFTER ${event} ON routines WHEN NEW.from_server = 0
    BEGIN
      INSERT INTO sync_outbox (key, user_id, kind, item_id, changed_at)
        SELECT ${keyAt('now.t')}, NEW.user_id, '${SYNC_KIND_ROUTINE}', NEW.id, now.t FROM (SELECT ${NOW_MS} AS t) AS now;
    END;`;
}

// Every save queues the routine in the same statement. A downloaded routine is written with from_server = 1 and isn't
// queued back; saving it here sets from_server to 0. Routines saved before this ran are queued once, now.
export const routineSyncMigration = {
  name: '0010-routine-sync',
  sql: `
    ALTER TABLE routines ADD COLUMN from_server INTEGER NOT NULL DEFAULT 0 CHECK (from_server IN (0, 1));
    ${enqueueSaved('INSERT')}
    ${enqueueSaved('UPDATE')}
    INSERT INTO sync_outbox (key, user_id, kind, item_id, changed_at)
      SELECT ${keyAt('now.t')}, routines.user_id, '${SYNC_KIND_ROUTINE}', routines.id, now.t FROM routines, (SELECT ${NOW_MS} AS t) AS now;
  `,
};
