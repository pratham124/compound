// Checks a copy of the phone's compound.db after a deleted workout synced:
// at least one sync_deleted row with from_server = 0, and no rows left in sync_outbox.
// Usage: node phone-deleted-check.mjs <folder holding compound.db>
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

const folder = process.argv[2];

if (folder === undefined) {
  console.error('Usage: node phone-deleted-check.mjs <folder holding compound.db>');
  process.exit(2);
}

const db = new DatabaseSync(join(folder, 'compound.db'));

try {
  const deleted = db.prepare("SELECT item_id, from_server FROM sync_deleted WHERE kind = 'workout'").all();
  const outbox = db.prepare('SELECT count(*) as count FROM sync_outbox').get();

  const localDelete = deleted.some((row) => row.from_server === 0);

  if (!localDelete || (outbox?.count ?? 1) !== 0) {
    console.error(`Expected local sync_deleted (from_server=0) and empty sync_outbox; got deleted=${JSON.stringify(deleted)}, outbox=${outbox?.count}`);
    process.exit(1);
  }

  console.log(`sync_deleted=${deleted.length} sync_outbox=0`);
} finally {
  db.close();
}
