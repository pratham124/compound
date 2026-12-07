// sync_held: per person and item, the change (changed_at, key) this phone's copy is known to hold, from an upload the
// server applied or a download it stored. A download stores only a newer change, so the phone's own upload coming back
// leaves its copy alone. Any new outbox row for an item clears its record, because the copy now holds an edit that may
// rank below the recorded change (a phone clock behind another device's) and lose to it. sync_unreadable: downloaded items this app version couldn't read, with that version, so an
// updated app downloads their kind again from the start.
export const syncDownloadStateMigration = {
  name: '0007-sync-download-state',
  sql: `
    CREATE TABLE sync_held (
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      item_id TEXT NOT NULL,
      changed_at INTEGER NOT NULL,
      key TEXT NOT NULL,
      PRIMARY KEY (user_id, kind, item_id)
    );
    CREATE TRIGGER sync_outbox_unholds AFTER INSERT ON sync_outbox
    BEGIN
      DELETE FROM sync_held WHERE user_id = NEW.user_id AND kind = NEW.kind AND item_id = NEW.item_id;
    END;
    CREATE TABLE sync_unreadable (
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      item_id TEXT NOT NULL,
      app_version TEXT NOT NULL,
      PRIMARY KEY (user_id, kind, item_id)
    );
  `,
};
