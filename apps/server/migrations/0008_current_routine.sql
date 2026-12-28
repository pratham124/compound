-- Workouts module (PRD section 5): which routine is current. It is the person's routine with the latest current_since, or
-- their oldest routine while none has one, so a routine becomes current by one write to its own row.
-- Below the owner pool's 2 s client timeout, so Postgres gives up the wait itself instead of leaving the ALTER queued in
-- front of uploads.
set local lock_timeout = '1s';

alter table routines add column current_since timestamptz;
