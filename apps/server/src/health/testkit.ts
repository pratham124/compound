import { randomUUID } from 'node:crypto';

import type { HealthType, HealthUpload, UserId } from '@compound/contracts';
import { z } from 'zod';

import { withUser } from '../identity/profileStore.ts';
import type { startIdentity } from '../identity/testkit.ts';

type Identity = Awaited<ReturnType<typeof startIdentity>>;

export const WATCH = 'com.apple.health.5D1B7A52-0000-4000-8000-000000000001';

export function sleepSample(start: number, id: string = randomUUID()) {
  return { id, start, end: start + 30 * 60_000, source: WATCH, stage: 'core' as const };
}

export function measuredSample(start: number, value: number, id: string = randomUUID()) {
  return { id, start, end: start, source: WATCH, value };
}

export function sendUpload(
  identity: Identity,
  headers: { cookie?: string },
  upload: z.input<typeof HealthUpload>,
) {
  return identity.client.inject({
    method: 'POST',
    url: '/me/health/uploads',
    headers,
    payload: upload,
  });
}

const Day = z.object({
  day: z.string(),
  type: z.string(),
  samples: z.record(z.string(), z.unknown()),
});

const Pending = z.object({ day: z.string(), generation: z.coerce.number() });

const Status = z.object({
  type: z.string(),
  last_read_at: z.date(),
  last_data_at: z.date().nullable(),
});

const SyncTimes = z.object({
  last_read_at: z.date(),
  last_synced_at: z.date(),
  last_data_at: z.date().nullable(),
});

/** One type's sync times, the server's own included. */
export async function syncTimes(identity: Identity, userId: UserId, type: HealthType) {
  const { rows } = await withUser(identity.connections.apiPool, userId, (query) =>
    query(
      'select last_read_at, last_synced_at, last_data_at from health_sync_status where type = $1',
      [type],
    ),
  );

  return SyncTimes.parse(rows[0]);
}

/** What the server holds for one person, read as that person. */
export async function storedHealth(identity: Identity, userId: UserId) {
  return withUser(identity.connections.apiPool, userId, async (query) => {
    const days = await query(
      'select utc_day::text as day, type, samples from health_day_samples order by utc_day, type',
    );

    const pending = await query(
      'select utc_day::text as day, generation from health_pending_summary_days order by utc_day',
    );

    const status = await query(
      'select type, last_read_at, last_data_at from health_sync_status order by type',
    );

    return {
      days: z.array(Day).parse(days.rows),
      pending: z.array(Pending).parse(pending.rows),
      status: z.array(Status).parse(status.rows),
    };
  });
}
