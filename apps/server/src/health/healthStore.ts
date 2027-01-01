import {
  HEALTH_SAMPLE_TYPES,
  HealthSyncStatus,
  utcDayOf,
  type HealthType,
  type HealthUpload,
  type StepDay,
  type UserId,
} from '@compound/contracts';
import type pg from 'pg';
import { z } from 'zod';

import { withUser, type UserQuery } from '../identity/profileStore.ts';

// One upload at a time per person, held to commit. Without it, a sample's upload could check for a deletion that another
// upload has made but not committed, and store the sample again. A key space apart from the sync module's 4190002.
const ONE_UPLOAD_PER_PERSON = 'select pg_advisory_xact_lock(4190003, hashtext($1))';

const REMEMBER_DELETIONS = `insert into health_deleted_samples (user_id, sample_id)
  select $1, unnest($2::uuid[]) on conflict do nothing`;

// The stored copy of a sample wins, so it keeps the readAt it first arrived with. A replay changes nothing and returns
// nothing.
const ADD_SAMPLES = `insert into health_day_samples as stored (user_id, utc_day, type, samples, client_read_at)
  select $1, i.utc_day, i.type, jsonb_object_agg(i.sample_id, i.sample), $3::timestamptz
    from jsonb_to_recordset($2::jsonb) as i (type text, utc_day date, sample_id uuid, sample jsonb)
   where i.type in ('sleep', 'resting_heart_rate', 'hrv')
     and not exists (select 1 from health_deleted_samples d where d.user_id = $1 and d.sample_id = i.sample_id)
   group by i.utc_day, i.type
  on conflict (user_id, utc_day, type) do update
    set samples = excluded.samples || stored.samples,
        client_read_at = greatest(stored.client_read_at, excluded.client_read_at)
    where (excluded.samples || stored.samples) is distinct from stored.samples
  returning type, utc_day::text as utc_day, true as has_data`;

const REMOVE_SAMPLES = `update health_day_samples set samples = samples - ($2::uuid[])::text[]
   where user_id = $1 and type = $3 and samples ?| ($2::uuid[])::text[]
  returning type, utc_day::text as utc_day, false as has_data`;

// Every later read moves client_read_at on, even one whose steps are the same, or an older upload arriving after it would
// still look newer than the row. Only a day whose steps changed is returned.
const REPLACE_STEP_DAYS = `with incoming as (
    select i.utc_day, i.hours from jsonb_to_recordset($2::jsonb) as i (utc_day date, hours jsonb)
  ), before as (
    select utc_day, d.samples from health_day_samples d join incoming using (utc_day)
     where d.user_id = $1 and d.type = 'steps'
  ), written as (
    insert into health_day_samples as stored (user_id, utc_day, type, samples, client_read_at)
    select $1, utc_day, 'steps', hours, $3::timestamptz from incoming
    on conflict (user_id, utc_day, type) do update
      set samples = excluded.samples, client_read_at = excluded.client_read_at
      where stored.client_read_at < excluded.client_read_at
    returning utc_day, samples
  )
  select 'steps' as type, utc_day::text as utc_day, written.samples <> '{}' as has_data
    from written left join before using (utc_day)
   where before.samples is distinct from written.samples`;

// Never "do nothing" on a conflict: that takes no lock on the row, so a rebuild could clear it while this upload is still
// open and the change would never be summarised.
const MARK_PENDING = `insert into health_pending_summary_days as stored (user_id, utc_day)
  select $1, day from unnest($2::date[]) as day group by day order by day
  on conflict (user_id, utc_day) do update set marked_at = now(), generation = stored.generation + 1`;

const RECORD_SYNC = `insert into health_sync_status as stored (user_id, type, last_read_at, last_synced_at, last_data_at)
  select $1, i.type, least($3::timestamptz, now()), now(),
         case when i.has_data then least($3::timestamptz, now()) end
    from jsonb_to_recordset($2::jsonb) as i (type text, has_data boolean)
  on conflict (user_id, type) do update
    set last_read_at = greatest(stored.last_read_at, excluded.last_read_at),
        last_synced_at = excluded.last_synced_at,
        last_data_at = greatest(stored.last_data_at, excluded.last_data_at)`;

const READ_STATUS =
  'select max(last_synced_at) as last_synced_at from health_sync_status where user_id = $1';

const ChangedDays = z.array(
  z.object({
    type: z.enum([...HEALTH_SAMPLE_TYPES, 'steps']),
    utc_day: z.string(),
    has_data: z.boolean(),
  }),
);

type ChangedDay = z.infer<typeof ChangedDays>[number];

const StatusRow = z
  .object({ last_synced_at: z.date().nullable() })
  .transform(({ last_synced_at }) => ({ lastSyncedAt: last_synced_at?.getTime() ?? null }));

export async function readSyncStatus(query: UserQuery, userId: UserId): Promise<HealthSyncStatus> {
  const { rows } = await query(READ_STATUS, [userId]);

  return StatusRow.parse(rows[0]);
}

/** The samples of every type, each with the UTC day it starts on. The day is worked out here, never taken from the phone. */
function samplesByDay(upload: HealthUpload) {
  const { readAt } = upload;

  return HEALTH_SAMPLE_TYPES.flatMap((type) =>
    (upload[type]?.samples ?? []).map(({ id, ...sample }) => ({
      type,
      utc_day: utcDayOf(sample.start),
      sample_id: id,
      sample: { ...sample, readAt },
    })),
  );
}

type Write = { query: UserQuery; userId: UserId; upload: HealthUpload };

async function writeSamples({ query, userId, upload }: Write): Promise<ChangedDay[]> {
  const samples = samplesByDay(upload);
  const deletedIds = HEALTH_SAMPLE_TYPES.flatMap((type) => upload[type]?.deleted ?? []);
  const changed: ChangedDay[] = [];

  if (deletedIds.length > 0) {
    await query(REMEMBER_DELETIONS, [userId, deletedIds]);
  }

  if (samples.length > 0) {
    const added = await query(ADD_SAMPLES, [
      userId,
      JSON.stringify(samples),
      new Date(upload.readAt),
    ]);

    changed.push(...ChangedDays.parse(added.rows));
  }

  for (const type of HEALTH_SAMPLE_TYPES) {
    const ids = upload[type]?.deleted ?? [];

    if (ids.length > 0) {
      const removed = await query(REMOVE_SAMPLES, [userId, ids, type]);

      changed.push(...ChangedDays.parse(removed.rows));
    }
  }

  return changed;
}

async function writeSteps(
  { query, userId, upload }: Write,
  days: readonly StepDay[],
): Promise<ChangedDay[]> {
  const rows = days.map(({ utcDay, hours }) => ({ utc_day: utcDay, hours }));

  const replaced = await query(REPLACE_STEP_DAYS, [
    userId,
    JSON.stringify(rows),
    new Date(upload.readAt),
  ]);

  return ChangedDays.parse(replaced.rows);
}

function typesRead(upload: HealthUpload): HealthType[] {
  return ([...HEALTH_SAMPLE_TYPES, 'steps'] as const).filter((type) => upload[type] !== undefined);
}

/** Stores one upload in one transaction. Sending it again, or late, leaves the same samples and marks no day. */
export function storeUpload({
  pool,
  userId,
  upload,
}: {
  pool: pg.Pool;
  userId: UserId;
  upload: HealthUpload;
}): Promise<HealthSyncStatus> {
  return withUser(pool, userId, async (query) => {
    const write = { query, userId, upload };

    await query(ONE_UPLOAD_PER_PERSON, [userId]);

    const changed = await writeSamples(write);

    if (upload.steps !== undefined && upload.steps.days.length > 0) {
      changed.push(...(await writeSteps(write, upload.steps.days)));
    }

    if (changed.length > 0) {
      await query(MARK_PENDING, [userId, changed.map(({ utc_day }) => utc_day)]);
    }

    const read = typesRead(upload).map((type) => ({
      type,
      has_data: changed.some((day) => day.type === type && day.has_data),
    }));

    await query(RECORD_SYNC, [userId, JSON.stringify(read), new Date(upload.readAt)]);

    return readSyncStatus(query, userId);
  });
}
