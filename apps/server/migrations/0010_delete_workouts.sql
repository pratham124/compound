-- Sync and workouts modules (PRD section 5): deleting a finished workout.
-- Below the owner pool's 2 s client timeout, so Postgres gives up the wait itself instead of leaving the ALTER queued in
-- front of uploads.
set local lock_timeout = '1s';

-- The winning change deleted the item. The row stays for good and outranks every edit, so a late upload or another
-- device's edit can't bring the item back.
alter table sync_versions add column deleted boolean not null default false;

-- Only a person's own workouts: workouts_own_rows (0004) is for all commands, so its user_id check covers delete too. The
-- cascades, run as the table owner, take the exercises and sets.
grant delete on workouts to compound_api;
