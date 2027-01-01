-- Health module (PRD section 6): Apple Health samples in day buckets, the days waiting for a summary rebuild, and sync status.
-- The foreign keys to users lock users while they are added; below the owner pool's 2 s client timeout, so Postgres gives
-- up the wait itself instead of leaving the CREATE queued in front of sign-in writes.
set local lock_timeout = '1s';

-- One row per person, day and type. The day is the UTC date a sample starts on, never a local date, so the same sample
-- always lands in the same row even after the person changes time zone. Sleep nights and local days are worked out from
-- the samples' own times when a summary is built.
create table health_day_samples (
  user_id uuid not null references users (id) on delete cascade,
  utc_day date not null,
  type text not null check (type in ('sleep', 'steps', 'resting_heart_rate', 'hrv')),
  -- Keyed by Apple Health's sample id, so adding a sample twice changes nothing. Steps are keyed by UTC hour (0 to 23).
  -- An emptied day stays as {}.
  samples jsonb not null check (jsonb_typeof(samples) = 'object'),
  -- The phone's own clock at its latest read stored here, exactly as sent. For steps, a later read moves it on even when
  -- nothing changed, and an earlier one is ignored, so a retry has to compare as the same moment every time: never clamp
  -- this to the server's clock.
  client_read_at timestamptz not null,
  primary key (user_id, utc_day, type)
);

-- Samples deleted in Apple Health, kept for good, so an older upload that arrives late can't bring one back. Apple sends a
-- deletion as an id with no date, and may send one for a sample the server never had.
create table health_deleted_samples (
  user_id uuid not null references users (id) on delete cascade,
  sample_id uuid not null,
  primary key (user_id, sample_id)
);

-- Days whose samples changed since their summaries were last built.
create table health_pending_summary_days (
  user_id uuid not null references users (id) on delete cascade,
  utc_day date not null,
  marked_at timestamptz not null default now(),
  -- Goes up by one with every change. The rebuild clears a row only if this is still what it read, because marked_at is
  -- when a transaction began, not when it committed.
  generation bigint not null default 1,
  primary key (user_id, utc_day)
);

create table health_sync_status (
  user_id uuid not null references users (id) on delete cascade,
  type text not null check (type in ('sleep', 'steps', 'resting_heart_rate', 'hrv')),
  -- The phone's clock at its latest successful read of this type, never later than the server's, and the server's clock
  -- when the latest upload arrived.
  last_read_at timestamptz not null,
  last_synced_at timestamptz not null,
  -- The latest read whose data was new to the server. Null until some arrives, which is all an app can know about a
  -- denied permission.
  last_data_at timestamptz,
  primary key (user_id, type)
);

alter table health_day_samples enable row level security;
alter table health_day_samples force row level security;
alter table health_deleted_samples enable row level security;
alter table health_deleted_samples force row level security;
alter table health_pending_summary_days enable row level security;
alter table health_pending_summary_days force row level security;
alter table health_sync_status enable row level security;
alter table health_sync_status force row level security;

create policy health_day_samples_own_rows on health_day_samples to compound_api
  using (user_id = app_user_id()) with check (user_id = app_user_id());
create policy health_deleted_samples_own_rows on health_deleted_samples to compound_api
  using (user_id = app_user_id()) with check (user_id = app_user_id());
create policy health_pending_summary_days_own_rows on health_pending_summary_days to compound_api
  using (user_id = app_user_id()) with check (user_id = app_user_id());
create policy health_sync_status_own_rows on health_sync_status to compound_api
  using (user_id = app_user_id()) with check (user_id = app_user_id());

-- No delete on any of them: a deleted sample leaves its day's row, a deletion is kept for good, and clearing pending days
-- comes with the rebuild worker.
grant select, insert, update on health_day_samples to compound_api;
grant select, insert on health_deleted_samples to compound_api;
grant select, insert, update on health_pending_summary_days to compound_api;
grant select, insert, update on health_sync_status to compound_api;
