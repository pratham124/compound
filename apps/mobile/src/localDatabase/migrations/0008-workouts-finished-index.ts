// Last time in the logger reads each exercise's newest finished workout. This index lets that read walk one person's
// finished workouts newest first and stop at the first match, instead of scanning and sorting the table per exercise.
export const workoutsFinishedIndexMigration = {
  name: '0008-workouts-finished-index',
  sql: `
    CREATE INDEX workouts_finished_by_person ON workouts(user_id, finished_at DESC, id DESC) WHERE finished_at IS NOT NULL;
  `,
};
