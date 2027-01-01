import {
  HealthUpload,
  startOfUtcDay,
  UserId,
  UtcDay,
  utcDayOf,
  UuidV7,
  type HealthSampleId,
  type HealthType,
  type StepDay,
} from '@compound/contracts';
import { z } from 'zod';

import type { LocalDatabase } from '../localDatabase/migrations.ts';
import { uuidv7 } from '../localDatabase/uuidv7.ts';
import { DAY_MS, type StepSampleDays } from './healthSource.ts';

const HISTORY_MS = 90 * DAY_MS;

/** Rows written by one statement, so a long import neither waits on a write per row nor holds the database for long. */
const ROWS_PER_WRITE = 500;

/**
 * Steps go up as whole UTC days, so they begin with the first whole day of the imported history. Part of a day would
 * replace a fuller copy the server has from before a reinstall.
 */
export function firstStepDay(importFrom: number) {
  return startOfUtcDay(importFrom + DAY_MS - 1);
}

const Connection = z
  .object({ user_id: UserId, import_from: z.number(), last_synced_at: z.number().nullable() })
  .transform(({ user_id, import_from, last_synced_at }) => ({
    userId: user_id,
    importFrom: import_from,
    lastSyncedAt: last_synced_at,
  }));

export type Connection = z.infer<typeof Connection>;

const Anchor = z.object({ anchor: z.string() });

const SentSteps = z.object({ utc_day: UtcDay, hours: z.string() });

const CoveredDays = z.object({ first_day: UtcDay, last_day: UtcDay });

const Day = z.object({ utc_day: UtcDay });

/** `body` is null when this version of the app can't read what was stored. */
const QueuedUpload = z.object({
  id: UuidV7,
  body: z.string().transform((text) => {
    try {
      return HealthUpload.parse(JSON.parse(text));
    } catch {
      return null;
    }
  }),
});

function groupsOf<Row>(rows: readonly Row[], size: number) {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, group) =>
    rows.slice(group * size, (group + 1) * size),
  );
}

function hasData(upload: HealthUpload) {
  const { sleep, resting_heart_rate, hrv, steps } = upload;

  return (
    [sleep, resting_heart_rate, hrv].some(
      (read) => read !== undefined && read.samples.length + read.deleted.length > 0,
    ) || (steps?.days.length ?? 0) > 0
  );
}

/** What this phone remembers about health sync, in the local database. */
export function createHealthSyncStore(db: LocalDatabase) {
  return {
    /** Connecting again keeps where the person's reads had got to. */
    async connect(userId: UserId, now: number) {
      await db.runAsync(
        `INSERT INTO health_connections (user_id, connected_at, import_from) VALUES (?, ?, ?)
          ON CONFLICT (user_id) DO UPDATE SET connected_at = excluded.connected_at`,
        userId,
        now,
        now - HISTORY_MS,
      );
    },

    /** The person whose data this phone syncs, or null before anyone connects. */
    async connection(): Promise<Connection | null> {
      const [row] = await db.getAllAsync(
        'SELECT user_id, import_from, last_synced_at FROM health_connections ORDER BY connected_at DESC, rowid DESC LIMIT 1',
      );

      return row === undefined ? null : Connection.parse(row);
    },

    async anchor(userId: UserId, type: HealthType): Promise<string | null> {
      const [row] = await db.getAllAsync(
        'SELECT anchor FROM health_anchors WHERE user_id = ? AND type = ?',
        userId,
        type,
      );

      return row === undefined ? null : Anchor.parse(row).anchor;
    },

    async setAnchor(userId: UserId, type: HealthType, anchor: string) {
      await db.runAsync(
        `INSERT INTO health_anchors (user_id, type, anchor) VALUES (?, ?, ?)
          ON CONFLICT (user_id, type) DO UPDATE SET anchor = excluded.anchor`,
        userId,
        type,
        anchor,
      );
    },

    /** The hours last queued for each UTC day from `from` on, as the JSON `setStepDays` wrote. */
    async sentStepDays(userId: UserId, from: UtcDay): Promise<Map<UtcDay, string>> {
      const rows = await db.getAllAsync(
        'SELECT utc_day, hours FROM health_step_days WHERE user_id = ? AND utc_day >= ?',
        userId,
        from,
      );

      return new Map(
        z
          .array(SentSteps)
          .parse(rows)
          .map(({ utc_day, hours }) => [utc_day, hours]),
      );
    },

    async setStepDays(userId: UserId, days: readonly StepDay[]) {
      const rows = days.map(({ utcDay, hours }) => ({ utcDay, hours: JSON.stringify(hours) }));

      for (const group of groupsOf(rows, ROWS_PER_WRITE)) {
        // SQLite reads "ON CONFLICT" after a bare SELECT as a join, hence the WHERE.
        await db.runAsync(
          `INSERT INTO health_step_days (user_id, utc_day, hours)
            SELECT ?, json_extract(value, '$.utcDay'), json_extract(value, '$.hours') FROM json_each(?) WHERE true
            ON CONFLICT (user_id, utc_day) DO UPDATE SET hours = excluded.hours`,
          userId,
          JSON.stringify(group),
        );
      }
    },

    /** Forgets the hourly steps of days more than 90 days back. */
    async pruneStepDays(userId: UserId, now: number) {
      await db.runAsync(
        'DELETE FROM health_step_days WHERE user_id = ? AND utc_day < ?',
        userId,
        utcDayOf(now - HISTORY_MS),
      );
    },

    async rememberStepSamples(userId: UserId, samples: readonly StepSampleDays[]) {
      for (const group of groupsOf(samples, ROWS_PER_WRITE)) {
        await db.runAsync(
          `INSERT OR IGNORE INTO health_step_samples (user_id, id, first_day, last_day)
            SELECT ?, json_extract(value, '$.id'), json_extract(value, '$.firstDay'), json_extract(value, '$.lastDay')
              FROM json_each(?)`,
          userId,
          JSON.stringify(group),
        );
      }
    },

    /** The days covered by those of these samples that were remembered. */
    async daysOfStepSamples(userId: UserId, ids: readonly HealthSampleId[]) {
      const rows = await db.getAllAsync(
        `SELECT DISTINCT first_day, last_day FROM health_step_samples
          WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))`,
        userId,
        JSON.stringify(ids),
      );

      return z
        .array(CoveredDays)
        .parse(rows)
        .map(({ first_day, last_day }) => ({ firstDay: first_day, lastDay: last_day }));
    },

    /** Which of these days every remembered sample has been deleted from, once the samples in `deleted` are gone. */
    async daysLeftEmpty(
      userId: UserId,
      days: readonly UtcDay[],
      deleted: readonly HealthSampleId[],
    ): Promise<UtcDay[]> {
      const rows = await db.getAllAsync(
        `SELECT day.value AS utc_day FROM json_each(?) AS day WHERE NOT EXISTS (
            SELECT 1 FROM health_step_samples AS s
              WHERE s.user_id = ? AND s.first_day <= day.value AND s.last_day >= day.value
                AND s.id NOT IN (SELECT value FROM json_each(?)))`,
        JSON.stringify(days),
        userId,
        JSON.stringify(deleted),
      );

      return z
        .array(Day)
        .parse(rows)
        .map(({ utc_day }) => utc_day);
    },

    async forgetStepSamples(userId: UserId, ids: readonly HealthSampleId[]) {
      await db.runAsync(
        'DELETE FROM health_step_samples WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))',
        userId,
        JSON.stringify(ids),
      );
    },

    /** A read that found nothing new only says sync ran, so it takes the place of earlier ones still waiting. */
    async queue(userId: UserId, upload: HealthUpload) {
      const withData = hasData(upload);

      if (!withData) {
        await db.runAsync('DELETE FROM health_uploads WHERE user_id = ? AND has_data = 0', userId);
      }

      await db.runAsync(
        'INSERT INTO health_uploads (id, user_id, body, has_data) VALUES (?, ?, ?, ?)',
        uuidv7(),
        userId,
        JSON.stringify(upload),
        withData ? 1 : 0,
      );
    },

    /** The oldest upload waiting. One the server refused is tried once more by each new version of the app. */
    async nextUpload(userId: UserId, appVersion: string) {
      const [row] = await db.getAllAsync(
        `SELECT id, body FROM health_uploads
          WHERE user_id = ? AND (refused_app_version IS NULL OR refused_app_version <> ?) ORDER BY rowid LIMIT 1`,
        userId,
        appVersion,
      );

      return row === undefined ? null : QueuedUpload.parse(row);
    },

    async uploaded(userId: UserId, id: string, syncedAt: number | null) {
      await db.runAsync('DELETE FROM health_uploads WHERE user_id = ? AND id = ?', userId, id);
      await db.runAsync(
        'UPDATE health_connections SET last_synced_at = ? WHERE user_id = ?',
        syncedAt,
        userId,
      );
    },

    async refused(userId: UserId, id: string, appVersion: string) {
      await db.runAsync(
        'UPDATE health_uploads SET refused_app_version = ? WHERE user_id = ? AND id = ?',
        appVersion,
        userId,
        id,
      );
    },
  };
}

export type HealthSyncStore = ReturnType<typeof createHealthSyncStore>;
