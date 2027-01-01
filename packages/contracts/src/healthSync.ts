import { z } from 'zod';

const DAY_MS = 86_400_000;

/** Milliseconds since 1970, up to the year 2100, so every instant has a plain YYYY-MM-DD date. */
const Instant = z.number().int().min(0).max(4_102_444_800_000);

/** Apple Health's own id for a sample. Swift writes it in capitals and Postgres in lower case, so it is lowered here. */
export const HealthSampleId = z.uuid().toLowerCase().brand<'HealthSampleId'>();

export type HealthSampleId = z.infer<typeof HealthSampleId>;

/** The app or device that recorded a sample. Its display name is left out, because it often holds the person's name. */
const SourceBundleId = z.string().regex(/^[\x21-\x7e]{1,255}$/);

export const SleepStage = z.enum(['in_bed', 'asleep', 'awake', 'core', 'deep', 'rem']);

export type SleepStage = z.infer<typeof SleepStage>;

const sampleFields = {
  id: HealthSampleId,
  start: Instant,
  end: Instant,
  source: SourceBundleId,
};

export const SleepSample = z
  .object({ ...sampleFields, stage: SleepStage })
  .refine(({ start, end }) => end >= start);

export type SleepSample = z.infer<typeof SleepSample>;

/** Resting heart rate in beats per minute, or HRV (SDNN) in milliseconds. */
export const MeasuredSample = z
  .object({ ...sampleFields, value: z.number().positive().max(10_000) })
  .refine(({ start, end }) => end >= start);

export type MeasuredSample = z.infer<typeof MeasuredSample>;

/** The types sent sample by sample. Steps go up as hourly totals instead. */
export const HEALTH_SAMPLE_TYPES = ['sleep', 'resting_heart_rate', 'hrv'] as const;

export type HealthSampleType = (typeof HEALTH_SAMPLE_TYPES)[number];

export type HealthType = HealthSampleType | 'steps';

/** A date as it is in UTC, never the person's own calendar day. */
export const UtcDay = z.iso.date().brand<'UtcDay'>();

export type UtcDay = z.infer<typeof UtcDay>;

export function utcDayOf(instant: number): UtcDay {
  return UtcDay.parse(new Date(instant).toISOString().slice(0, 10));
}

export function startOfUtcDay(instant: number): number {
  return instant - (instant % DAY_MS);
}

/**
 * Refuses a list that is too long before looking inside it. `z.array(item).max(length)` parses every item first, however
 * many there are.
 */
function cappedList<Item extends z.ZodType>(item: Item, length: number) {
  return z
    .custom<z.input<Item>[]>((list) => Array.isArray(list) && list.length <= length)
    .pipe(z.array(item));
}

const HOURS_IN_A_DAY = 24;

/** Steps in each UTC hour, "0" to "23". An hour with no data is left out, never sent as zero. */
export const HourlySteps = z
  .record(z.string(), z.custom<number>())
  .refine((hours) => Object.keys(hours).length <= HOURS_IN_A_DAY)
  .pipe(
    z.record(z.string().regex(/^(?:\d|1\d|2[0-3])$/), z.number().int().positive().max(1_000_000)),
  );

export type HourlySteps = z.infer<typeof HourlySteps>;

/**
 * Every hour of one UTC day as the phone read it, never part of a day: the server replaces the whole day. `{}` clears a
 * day whose steps were all deleted.
 */
export const StepDay = z.object({ utcDay: UtcDay, hours: HourlySteps });

export type StepDay = z.infer<typeof StepDay>;

export const HEALTH_UPLOAD_MAX_SAMPLES = 1000;

/** Enough for the 90 days read on connect, and today. */
export const HEALTH_UPLOAD_MAX_STEP_DAYS = 100;

const MAX_DELETIONS_PER_TYPE = 5000;

const deleted = cappedList(HealthSampleId, MAX_DELETIONS_PER_TYPE);

const sleepRead = z.object({
  samples: cappedList(SleepSample, HEALTH_UPLOAD_MAX_SAMPLES),
  deleted,
});

const measuredRead = z.object({
  samples: cappedList(MeasuredSample, HEALTH_UPLOAD_MAX_SAMPLES),
  deleted,
});

const stepsRead = z.object({ days: cappedList(StepDay, HEALTH_UPLOAD_MAX_STEP_DAYS) });

function hasRepeats(values: readonly string[]) {
  return new Set(values).size !== values.length;
}

/**
 * One read of Apple Health. A type is present when the phone could read it, even if it found nothing new, and missing
 * when the read failed, so the server can tell the two apart.
 */
export const HealthUpload = z
  .object({
    /** The phone's clock when it read the data. A retry sends the same one. */
    readAt: Instant,
    sleep: sleepRead.optional(),
    resting_heart_rate: measuredRead.optional(),
    hrv: measuredRead.optional(),
    steps: stepsRead.optional(),
  })
  .superRefine((upload, context) => {
    const ids = HEALTH_SAMPLE_TYPES.flatMap(
      (type) => upload[type]?.samples.map(({ id }) => id) ?? [],
    );

    if (ids.length > HEALTH_UPLOAD_MAX_SAMPLES) {
      context.addIssue({ code: 'custom', message: 'Too many samples in one upload' });
    }

    if (hasRepeats(ids)) {
      context.addIssue({ code: 'custom', message: 'The same sample twice in one upload' });
    }

    if (hasRepeats(upload.steps?.days.map(({ utcDay }) => utcDay) ?? [])) {
      context.addIssue({ code: 'custom', message: 'The same day of steps twice in one upload' });
    }
  });

export type HealthUpload = z.infer<typeof HealthUpload>;

/** `lastSyncedAt` is the server's clock at the latest upload, or null when there has never been one. */
export const HealthSyncStatus = z.object({ lastSyncedAt: z.number().int().nullable() });

export type HealthSyncStatus = z.infer<typeof HealthSyncStatus>;
