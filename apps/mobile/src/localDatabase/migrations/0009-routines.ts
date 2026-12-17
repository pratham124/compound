// A routine is stored whole as a JSON snapshot, like a workout, so saving it from the editor is one statement.
export const routinesMigration = {
  name: '0009-routines',
  sql: `
    CREATE TABLE routines (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      body TEXT NOT NULL
    );
    CREATE INDEX routines_by_person ON routines(user_id, id);
  `,
};
