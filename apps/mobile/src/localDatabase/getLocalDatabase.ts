import { openLocalDatabase } from './localDatabase.ts';
import { migrateLocalDatabase, type LocalDatabase } from './migrations.ts';

let opening: Promise<LocalDatabase> | undefined;

export function getLocalDatabase(): Promise<LocalDatabase> {
  opening ??= openLocalDatabase('compound.db')
    .then(async (db) => {
      await migrateLocalDatabase(db);

      return db;
    })
    .catch((error: Error) => {
      opening = undefined;
      throw error;
    });

  return opening;
}
