import { SYNC_KIND_WORKOUT } from '@compound/contracts';

// The same triggers as 0004, written out again rather than shared so that 0004's SQL can never change after it shipped.
function keyAt(t: string) {
  return `printf('%08x-%04x-7%03x-%x%03x-%012x', ${t} >> 16, ${t} & 65535, random() & 4095, 8 + (random() & 3), random() & 4095, random() & 281474976710655)`;
}

const NOW_MS = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";

function enqueueFinished(event: 'INSERT' | 'UPDATE') {
  return `
    CREATE TRIGGER workout_finished_${event.toLowerCase()} AFTER ${event} ON workouts WHEN NEW.finished_at IS NOT NULL AND NEW.from_server = 0
    BEGIN
      INSERT INTO sync_outbox (key, user_id, kind, item_id, changed_at)
        SELECT ${keyAt('now.t')}, NEW.user_id, '${SYNC_KIND_WORKOUT}', NEW.id, now.t FROM (SELECT ${NOW_MS} AS t) AS now;
    END;`;
}

// A downloaded workout is written with from_server = 1 and the triggers skip it, so it doesn't upload straight back.
// Saving it on this phone sets from_server back to 0, which queues it like any other edit.
export const workoutDownloadMigration = {
  name: '0006-workout-download',
  sql: `
    ALTER TABLE workouts ADD COLUMN from_server INTEGER NOT NULL DEFAULT 0 CHECK (from_server IN (0, 1));
    DROP TRIGGER workout_finished_insert;
    DROP TRIGGER workout_finished_update;
    ${enqueueFinished('INSERT')}
    ${enqueueFinished('UPDATE')}
  `,
};
