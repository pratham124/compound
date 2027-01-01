# The phone's local database

For the logger: open the database with `openLocalDatabase(name)` from `localDatabase.ts`. Never call `expo-sqlite`'s `openDatabaseAsync` directly.

## Why

[PRD section 11](../../../../docs/prd/README.md#11-accounts-privacy-and-security) says the local database is excluded from iCloud backup. `expo-sqlite` has no option for that, and it puts databases in `Documents/SQLite`, which iOS backs up. JavaScript can't set the exclusion flag either.

## How

`apps/mobile/modules/backup-exclusion` is a small local Expo module (Swift, iOS only). Its `prepareDatabaseDirectory()`:

1. creates `Library/Application Support/compound-db/`,
2. sets `isExcludedFromBackup` (`NSURLIsExcludedFromBackupKey`) on that directory,
3. returns its path.

`openLocalDatabase` calls it before every open and passes the path as `expo-sqlite`'s `directory` argument. The flag is on the directory, so the `-wal` and `-shm` files SQLite creates later are excluded too. Calling it on every open is cheap and sets the flag again if it was ever lost.

On Android there is no module, so the database opens in `expo-sqlite`'s default folder. Android backup is out of scope for the PRD. On iOS a missing module throws (`resolveBackupExclusion`) rather than falling back to `Documents/SQLite`: that folder is backed up, and a later correct build would open a different, empty file and strand sets that hadn't uploaded.

## Rules for the logger

- One database file, opened through `openLocalDatabase`. A second database opened another way would be backed up.
- Don't move the database to `Library/Caches`: iOS may delete it under storage pressure, and it holds sets that haven't uploaded yet.
- Account deletion removes the database through `deleteDatabaseAsync(name, localDatabaseDirectory())`. `localDatabaseDirectory()` (in `localDatabase.ts`) returns the same folder `openLocalDatabase` uses, without opening a database. Deleting with no directory argument looks in `Documents/SQLite` and leaves the file behind.
- Don't use `expo-sqlite/kv-store` or `localStorage` for logged data. They still write to `expo-sqlite`'s default folder, which is backed up.
- A change to the module's Swift needs a new native build.

## Schema changes

`getLocalDatabase()` in `getLocalDatabase.ts` opens `compound.db` through the excluded-directory opener and runs `migrations.ts` before returning the connection. All app features share this file.

Add a new file to `migrations/` with a unique stable name, then append its exported migration to the registry in `migrations.ts`. Never edit a migration already shipped. The `local_migrations` table records names; each migration's SQL and ledger entry commit together, or both roll back. Later features own their new tables and migration files.

`workouts` contains an account UUID, a nullable finished timestamp, and a JSON snapshot, validated on read, of the workout and its unfinished input fields. A unique partial index permits one active workout per account.

`sync_outbox` (`0003-sync-outbox`) holds one row per change waiting to upload: its idempotency key, account, kind, item id and the phone's clock at the change. It holds no body; the kind reads the item as it is now when the row uploads (`../sync/`). `0004-workout-sync` adds the triggers that queue a workout in the same statement that saves it finished, and queues once the workouts finished before it ran. A new kind of item adds its own migration like `0004`, not a change to the outbox.

`sync_cursors` (`0005-sync-cursors`) holds, per person and kind, the server's cursor for the download, so each download asks only for what changed since the last one. `0006-workout-download` adds `workouts.from_server` and recreates `0004`'s triggers to skip rows written with it set: a downloaded workout is stored with `from_server = 1` and doesn't upload straight back, and `save` sets it to 0, so an edit made here queues like any other. A download never replaces a workout in progress, or one with a newer change here that the server hasn't taken (`../sync/`). `0007-sync-download-state` adds `sync_held`: per person and item, the change the copy is known to hold, recorded when the server applies this phone's upload or a download stores one. A download stores only a newer change, so the phone's own upload coming back down never replaces its fuller copy (unticked sets, typed weights). It also adds `sync_unreadable`: downloaded items this app version couldn't read, with that version. After an update, their kind's cursor is cleared so they come down again.

`0008-workouts-finished-index` adds an index on one person's finished workouts, newest first, so the logger's last time (`lastTimes` in `../workout/workoutStore.ts`, one statement for all the workout's exercises) stops at the newest match instead of scanning and sorting every workout.

`custom_exercises` (`0011-custom-exercises`) holds the exercises a person added themselves, under a UUIDv7 made on the phone. A workout or routine points at one by that id, the way it points at a bundled exercise by its catalogue id. Its key is `(user_id, id)`, as on the server, so two people signing in on one phone can hold the same id. It has its own `from_server` column and queuing triggers, like `routines` after `0010-routine-sync`.

`sync_deleted` (`0012-sync-deleted`) lists, per person and kind, the items deleted on this phone or another device. Rows are never removed, so a download already on its way can't bring an item back. Adding a row deletes, by triggers in the same statement, the item's own row and every change to it still in `sync_outbox`. A delete made here (`from_server = 0`) then queues itself as the item's only change. The table is the sync module's; a kind whose items can be deleted adds a trigger like `workout_deleted` for its own table.

`0013-health-sync` adds the five tables of Apple Health sync (`../health/`): who connected it, how far each type has been read, the steps last sent for each day, the UTC days each step sample covers, and the uploads waiting. It has its own queue rather than `sync_outbox`, because an upload has to keep the time it was read, and the outbox sends an item as it is now.

`uuidv7.ts` makes the UUIDv7 ids local rows and outbox keys use, so they sort by creation time.

## Checking it

`compound://dev-device-checks` (development and internal builds) creates a database and reports where it opened and whether that folder carries the exclusion flag (`checkLocalDatabaseBackup(db)` only reads the flag, it never sets it). The steps on the iPhone are in the pull request for issue #64.
