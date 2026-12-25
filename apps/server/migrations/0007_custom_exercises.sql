-- Workouts module (PRD section 5): exercises a person adds because the catalogue doesn't have them. Workouts and routines
-- keep pointing at exercises by plain text id, since that id is a catalogue id or one of these and may arrive first.
-- The foreign key to users locks users while it is added; below the owner pool's 2 s client timeout, so Postgres gives
-- up the wait itself instead of leaving the CREATE queued in front of sign-in writes.
set local lock_timeout = '1s';

create table custom_exercises (
  user_id uuid not null references users (id) on delete cascade,
  id uuid not null check (substr(id::text, 15, 1) = '7'),
  -- Exactly the names CustomExerciseBody returns: one line of text, with none of the whitespace JavaScript trims at
  -- either end. Plain btrim(name) strips only the ASCII space.
  name text not null check (
    char_length(name) between 1 and 60
    and name !~ '[\u0001-\u001f\u007f-\u009f\u2028\u2029]'
    and name = btrim(name, U&' \00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\202f\205f\3000\feff')
  ),
  primary_muscle text not null check (
    primary_muscle in (
      'chest', 'lats', 'middle back', 'lower back', 'traps', 'neck',
      'quadriceps', 'hamstrings', 'calves', 'glutes', 'adductors', 'abductors',
      'shoulders', 'biceps', 'triceps', 'forearms', 'abdominals'
    )
  ),
  equipment text not null check (
    equipment in (
      'barbell', 'dumbbell', 'body only', 'cable', 'machine', 'kettlebells',
      'bands', 'e-z curl bar', 'medicine ball', 'exercise ball', 'foam roll', 'other'
    )
  ),
  primary key (user_id, id)
);

alter table custom_exercises enable row level security;
alter table custom_exercises force row level security;

create policy custom_exercises_own_rows on custom_exercises to compound_api
  using (user_id = app_user_id()) with check (user_id = app_user_id());

-- No delete: deleting a custom exercise isn't in this ticket.
grant select, insert, update on custom_exercises to compound_api;
