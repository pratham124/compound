import { SYNC_KIND_CUSTOM_EXERCISE } from '@compound/contracts';

// Written out again rather than shared with 0004, 0006 and 0010, so their SQL can never change after they shipped.
function keyAt(t: string) {
  return `printf('%08x-%04x-7%03x-%x%03x-%012x', ${t} >> 16, ${t} & 65535, random() & 4095, 8 + (random() & 3), random() & 4095, random() & 281474976710655)`;
}

const NOW_MS = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";

function enqueueSaved(event: 'INSERT' | 'UPDATE') {
  return `
    CREATE TRIGGER custom_exercise_saved_${event.toLowerCase()} AFTER ${event} ON custom_exercises WHEN NEW.from_server = 0
    BEGIN
      INSERT INTO sync_outbox (key, user_id, kind, item_id, changed_at)
        SELECT ${keyAt('now.t')}, NEW.user_id, '${SYNC_KIND_CUSTOM_EXERCISE}', NEW.id, now.t FROM (SELECT ${NOW_MS} AS t) AS now;
    END;`;
}

// Every save queues the exercise in the same statement. A downloaded one is written with from_server = 1 and isn't
// queued back; saving it here sets from_server to 0.
export const customExercisesMigration = {
  name: '0011-custom-exercises',
  sql: `
    CREATE TABLE custom_exercises (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      primary_muscle TEXT NOT NULL,
      equipment TEXT NOT NULL,
      from_server INTEGER NOT NULL DEFAULT 0 CHECK (from_server IN (0, 1)),
      PRIMARY KEY (user_id, id)
    );
    ${enqueueSaved('INSERT')}
    ${enqueueSaved('UPDATE')}
  `,
};
