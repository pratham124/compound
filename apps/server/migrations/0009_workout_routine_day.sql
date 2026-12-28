-- Workouts module (PRD section 5): the routine day a workout was started from, named as it was then. All four are null for
-- an empty workout. No foreign keys: the workout can arrive before its routine, and it outlives a day that is removed.
-- Below the owner pool's 2 s client timeout, so Postgres gives up the wait itself instead of leaving the ALTER queued in
-- front of uploads.
set local lock_timeout = '1s';

alter table workouts
  add column routine_id uuid,
  add column routine_day_id uuid,
  add column routine_name text
    check (char_length(routine_name) between 1 and 60 and btrim(routine_name) <> ''),
  add column routine_day_name text
    check (char_length(routine_day_name) between 1 and 60 and btrim(routine_day_name) <> ''),
  add constraint workouts_routine_day_whole
    check (num_nonnulls(routine_id, routine_day_id, routine_name, routine_day_name) in (0, 4));
