import { Exercise } from '@compound/contracts';
import { z } from 'zod';

import { shownWeight, WeightUnit, WorkoutSet } from './workout.ts';

/** The ticked sets of one exercise from the most recent finished workout that has any. An exercise never done has no entry. */
export type LastTime = { finishedAt: number; sets: [WorkoutSet, ...WorkoutSet[]] };

export type LastTimes = ReadonlyMap<Exercise['id'], LastTime>;

export const noLastTimes: LastTimes = new Map();

const lastTimeSchema: z.ZodType<LastTime> = z.object({
  finishedAt: z.number(),
  sets: z.tuple([WorkoutSet], WorkoutSet),
});

const lastTimeText = z
  .string()
  .transform((text, context) => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'The numbers are not JSON' });

      return z.NEVER;
    }
  })
  .pipe(lastTimeSchema);

const lastTimeParamsSchema = z.object({
  exerciseId: Exercise.shape.id,
  unit: WeightUnit,
  lastTime: lastTimeText,
});

/** What the `train/last-time` sheet shows. It travels in the route's params, so the sheet needs nothing from the logger's state. */
export type LastTimeTarget = { exerciseId: Exercise['id']; unit: WeightUnit; lastTime: LastTime };

export function lastTimeParams({ exerciseId, unit, lastTime }: LastTimeTarget) {
  return { exerciseId, unit, lastTime: JSON.stringify(lastTime) };
}

/** The target a `train/last-time` link carries, or null when a param is missing, repeated or not what `lastTimeParams` wrote. */
export function parseLastTimeParams(
  params: Partial<Record<string, string | string[]>>,
): LastTimeTarget | null {
  const parsed = lastTimeParamsSchema.safeParse(params);

  return parsed.success ? parsed.data : null;
}

const shortDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

const shortDayWithYear = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const longDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

const longDayWithYear = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

function repsText(reps: string) {
  return reps === '1' ? '1 rep' : `${reps} reps`;
}

// en-GB puts a comma after the weekday ("Tue, 3 Nov"); the label drops it.
function dayText(format: Intl.DateTimeFormat, day: Date) {
  return format
    .formatToParts(day)
    .filter((part) => part.type !== 'literal')
    .map((part) => part.value)
    .join(' ');
}

/** "Tue 3 Nov", or "Tue 3 Nov 2025" when it isn't this year. */
export function shortDayText(time: number, now: Date = new Date()) {
  const day = new Date(time);

  return dayText(day.getFullYear() === now.getFullYear() ? shortDay : shortDayWithYear, day);
}

/** "Tuesday 3 November", for VoiceOver, or "Tuesday 3 November 2025" when it isn't this year. */
export function longDayText(time: number, now: Date = new Date()) {
  const day = new Date(time);

  return dayText(day.getFullYear() === now.getFullYear() ? longDay : longDayWithYear, day);
}

/** "Last time · Tue 3 Nov" on the button, and "Last time, Tuesday 3 November, 7 sets" for VoiceOver. The year shows only when it isn't this year's. */
export function lastTimeButton(lastTime: LastTime, now: Date = new Date()) {
  const count = lastTime.sets.length;

  return {
    text: `Last time · ${shortDayText(lastTime.finishedAt, now)}`,
    spoken: `Last time, ${longDayText(lastTime.finishedAt, now)}, ${count === 1 ? '1 set' : `${count} sets`}`,
  };
}

/** "70 kg × 8", or "8 reps" for bodyweight, for one row of the Last time sheet. */
export function lastTimeSet(set: WorkoutSet, unit: WeightUnit) {
  const { weight, unit: shownUnit } = shownWeight(set, unit);

  return weight.trim() === ''
    ? { text: repsText(set.reps), spoken: `bodyweight for ${repsText(set.reps)}` }
    : {
        text: `${weight} ${shownUnit} × ${set.reps}`,
        spoken: `${weight} ${shownUnit} for ${repsText(set.reps)}`,
      };
}

/** One-line summary for the Last time sheet: set count plus best weighted set, or total reps for bodyweight-only sessions. */
export function lastTimeSummary(lastTime: LastTime, unit: WeightUnit): string {
  const count = lastTime.sets.length;
  const setsLabel = count === 1 ? '1 set' : `${count} sets`;
  let best: { set: WorkoutSet; weight: number; reps: number } | null = null;

  for (const candidate of lastTime.sets) {
    const { weight } = shownWeight(candidate, unit);

    if (weight.trim() === '') {
      continue;
    }

    const numericWeight = Number(weight);
    const numericReps = Number(candidate.reps) || 0;

    if (!Number.isFinite(numericWeight)) {
      continue;
    }

    if (
      best === null ||
      numericWeight > best.weight ||
      (numericWeight === best.weight && numericReps > best.reps)
    ) {
      best = { set: candidate, weight: numericWeight, reps: numericReps };
    }
  }

  if (best !== null) {
    return `${setsLabel} · Best ${lastTimeSet(best.set, unit).text}`;
  }

  const totalReps = lastTime.sets.reduce(
    (sum, candidate) => sum + (Number(candidate.reps) || 0),
    0,
  );

  return `${setsLabel} · ${repsText(String(totalReps))}`;
}
