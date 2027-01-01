// health_connections: who connected Apple Health on this phone. Only the latest to connect is synced, because the phone has
// one Apple Health. health_anchors: how far each type has been read. health_step_days: the hourly steps last queued for
// each UTC day, so a read can tell which days changed. health_step_samples: the UTC days each step sample covers, because
// Apple reports a deletion by id alone. It holds no counts. health_uploads: reads waiting to be sent, oldest first by rowid,
// each with the time it was read. One the server refused stays, with the app version that sent it.
export const healthSyncMigration = {
  name: '0013-health-sync',
  sql: `
    CREATE TABLE health_connections (
      user_id TEXT PRIMARY KEY NOT NULL,
      connected_at INTEGER NOT NULL,
      import_from INTEGER NOT NULL,
      last_synced_at INTEGER
    );
    CREATE TABLE health_anchors (
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      anchor TEXT NOT NULL,
      PRIMARY KEY (user_id, type)
    );
    CREATE TABLE health_step_days (
      user_id TEXT NOT NULL,
      utc_day TEXT NOT NULL,
      hours TEXT NOT NULL,
      PRIMARY KEY (user_id, utc_day)
    );
    CREATE TABLE health_step_samples (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      first_day TEXT NOT NULL,
      last_day TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    ) WITHOUT ROWID;
    CREATE TABLE health_uploads (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      body TEXT NOT NULL,
      has_data INTEGER NOT NULL CHECK (has_data IN (0, 1)),
      refused_app_version TEXT
    );
  `,
};
