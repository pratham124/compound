-- Workouts module (PRD section 5): routines built by hand, their days in order, and each day's exercises with targets.
-- The foreign key to users locks users while it is added; below the owner pool's 2 s client timeout, so Postgres gives
-- up the wait itself instead of leaving the CREATE queued in front of sign-in writes.
set local lock_timeout = '1s';

create table routines (
  user_id uuid not null references users (id) on delete cascade,
  id uuid not null check (substr(id::text, 15, 1) = '7'),
  name text not null check (char_length(name) between 1 and 60 and btrim(name) <> ''),
  primary key (user_id, id)
);

create table routine_days (
  user_id uuid not null,
  routine_id uuid not null,
  id uuid not null check (substr(id::text, 15, 1) = '7'),
  position smallint not null check (position >= 0),
  name text not null check (char_length(name) between 1 and 60 and btrim(name) <> ''),
  primary key (user_id, id),
  foreign key (user_id, routine_id) references routines (user_id, id) on delete cascade
);

create index routine_days_routine_idx on routine_days (user_id, routine_id);

create table routine_day_exercises (
  user_id uuid not null,
  routine_day_id uuid not null,
  id uuid not null check (substr(id::text, 15, 1) = '7'),
  position smallint not null check (position >= 0),
  exercise_id text not null check (char_length(exercise_id) between 1 and 100),
  target_sets smallint not null check (target_sets between 1 and 10),
  target_reps smallint not null check (target_reps between 1 and 999),
  primary key (user_id, id),
  foreign key (user_id, routine_day_id) references routine_days (user_id, id) on delete cascade
);

create index routine_day_exercises_day_idx on routine_day_exercises (user_id, routine_day_id);

alter table routines enable row level security;
alter table routines force row level security;
alter table routine_days enable row level security;
alter table routine_days force row level security;
alter table routine_day_exercises enable row level security;
alter table routine_day_exercises force row level security;

create policy routines_own_rows on routines to compound_api
  using (user_id = app_user_id()) with check (user_id = app_user_id());
create policy routine_days_own_rows on routine_days to compound_api
  using (user_id = app_user_id()) with check (user_id = app_user_id());
create policy routine_day_exercises_own_rows on routine_day_exercises to compound_api
  using (user_id = app_user_id()) with check (user_id = app_user_id());

-- No delete on routines or routine_day_exercises: replacing a routine deletes its days, and the cascade (run as the
-- table owner) takes their exercises. Deleting a whole routine comes with its own ticket.
grant select, insert, update on routines to compound_api;
grant select, insert, delete on routine_days to compound_api;
grant select, insert on routine_day_exercises to compound_api;
