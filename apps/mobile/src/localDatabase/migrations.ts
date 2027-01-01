import { workoutMigration } from './migrations/0001-workouts.ts';
import { workoutPreferenceRevisionMigration } from './migrations/0002-workout-preference-revision.ts';
import { syncOutboxMigration } from './migrations/0003-sync-outbox.ts';
import { workoutSyncMigration } from './migrations/0004-workout-sync.ts';
import { syncCursorsMigration } from './migrations/0005-sync-cursors.ts';
import { workoutDownloadMigration } from './migrations/0006-workout-download.ts';
import { syncDownloadStateMigration } from './migrations/0007-sync-download-state.ts';
import { workoutsFinishedIndexMigration } from './migrations/0008-workouts-finished-index.ts';
import { routinesMigration } from './migrations/0009-routines.ts';
import { routineSyncMigration } from './migrations/0010-routine-sync.ts';
import { customExercisesMigration } from './migrations/0011-custom-exercises.ts';
import { syncDeletedMigration } from './migrations/0012-sync-deleted.ts';
import { healthSyncMigration } from './migrations/0013-health-sync.ts';

export type LocalDatabase = {
  execAsync: (sql: string) => Promise<void>;
  runAsync: (sql: string, ...params: (string | number | null)[]) => Promise<{ changes: number }>;
  getAllAsync: (sql: string, ...params: (string | number | null)[]) => Promise<object[]>;
};

export type LocalMigration = { name: string; sql: string };

export const migrations: readonly LocalMigration[] = [
  workoutMigration,
  workoutPreferenceRevisionMigration,
  syncOutboxMigration,
  workoutSyncMigration,
  syncCursorsMigration,
  workoutDownloadMigration,
  syncDownloadStateMigration,
  workoutsFinishedIndexMigration,
  routinesMigration,
  routineSyncMigration,
  customExercisesMigration,
  syncDeletedMigration,
  healthSyncMigration,
];

export async function migrateLocalDatabase(db: LocalDatabase, steps = migrations) {
  await db.execAsync(
    'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY NOT NULL);',
  );

  for (const migration of steps) {
    await db.execAsync('BEGIN IMMEDIATE');

    try {
      const applied = await db.getAllAsync(
        'SELECT name FROM local_migrations WHERE name = ?',
        migration.name,
      );

      if (applied.length === 0) {
        await db.execAsync(migration.sql);
        await db.runAsync('INSERT INTO local_migrations (name) VALUES (?)', migration.name);
      }

      await db.execAsync('COMMIT');
    } catch (error) {
      await db.execAsync('ROLLBACK');
      throw error;
    }
  }
}
