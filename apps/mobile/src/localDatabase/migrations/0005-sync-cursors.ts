// Where the download of each kind got to, per person, as the server's opaque cursor.
export const syncCursorsMigration = {
  name: '0005-sync-cursors',
  sql: `
    CREATE TABLE sync_cursors (
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      cursor TEXT NOT NULL,
      PRIMARY KEY (user_id, kind)
    );
  `,
};
