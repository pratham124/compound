import { Exercise } from '@compound/contracts';
import { z } from 'zod';

import { Workout } from './workout.ts';

/** A finished workout without its sets: enough for the calendar's dots and counts and the This week rows. */
export const PastWorkout = Workout.pick({ id: true, startedAt: true, routineDay: true }).extend({
  finishedAt: z.number().int().nonnegative(),
  exerciseIds: z.array(Exercise.shape.id),
});

export type PastWorkout = z.infer<typeof PastWorkout>;

export type PastWorkoutsState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; workouts: readonly PastWorkout[] };

/** A day on this phone's clock, as `2026-11-06`. These sort as dates. */
export const DayKey = z.iso.date().brand<'DayKey'>();

export type DayKey = z.infer<typeof DayKey>;

/** Months counted from January of year 0, so the next month is one more. */
const Month = z.number().int().brand<'Month'>();

export type Month = z.infer<typeof Month>;

const twoDigits = (value: number) => String(value).padStart(2, '0');

export function dayOf(date: Date): DayKey {
  return DayKey.parse(
    `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`,
  );
}

/** Midnight at the start of the day, on this phone's clock. */
export function startOfDay(day: DayKey): Date {
  return new Date(`${day}T00:00:00`);
}

/** "6:05 PM" */
export function clockText(time: Date) {
  const hours = time.getHours();

  return `${hours % 12 || 12}:${twoDigits(time.getMinutes())} ${hours < 12 ? 'AM' : 'PM'}`;
}

export function monthOf(date: Date): Month {
  return Month.parse(date.getFullYear() * 12 + date.getMonth());
}

export function stepMonth(month: Month, by: number): Month {
  return Month.parse(month + by);
}

function dateIn(month: Month, date: number) {
  return new Date(Math.floor(month / 12), month % 12, date);
}

const monthAndYear = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });

export function monthTitle(month: Month) {
  return monthAndYear.format(dateIn(month, 1));
}

/** Column headings for a week that starts on Monday. */
export const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

/** How many days after Monday the date falls; `getDay()` counts from Sunday. */
export function daysSinceMonday(date: Date) {
  return (date.getDay() + 6) % 7;
}

/** Midnight on the Monday of the week a day is in, or `after` days later. */
function fromMonday(day: DayKey, after: number) {
  const date = startOfDay(day);

  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - daysSinceMonday(date) + after,
  );
}

/** The seven days of the week a day is in, Monday first. */
export function weekOf(day: DayKey): DayKey[] {
  return WEEKDAY_LETTERS.map((_letter, index) => dayOf(fromMonday(day, index)));
}

/** The workouts that started in the week a day is in, in the order given. */
export function workoutsInWeek(workouts: readonly PastWorkout[], day: DayKey) {
  const start = fromMonday(day, 0).getTime();
  const end = fromMonday(day, 7).getTime();

  return workouts.filter(({ startedAt }) => startedAt >= start && startedAt < end);
}

export type CalendarDay = { key: DayKey; date: number; inMonth: boolean };

/** The most weeks a month can touch. Every month gets this many, so they all fill the same grid. */
export const WEEKS_SHOWN = 6;

/** The month in weeks from Monday to Sunday, filled out with the days of the months either side. */
export function monthWeeks(month: Month): CalendarDay[][] {
  const lead = daysSinceMonday(dateIn(month, 1));

  return Array.from({ length: WEEKS_SHOWN }, (_week, week) =>
    Array.from({ length: 7 }, (_day, weekday) => {
      const day = dateIn(month, week * 7 + weekday - lead + 1);

      return { key: dayOf(day), date: day.getDate(), inMonth: monthOf(day) === month };
    }),
  );
}

export type GroupedWorkouts<Key> = ReadonlyMap<Key, readonly PastWorkout[]>;

/** Workouts by when they started, each group's in the order given. */
function groupByStart<Key>(
  workouts: readonly PastWorkout[],
  keyOf: (started: Date) => Key,
): GroupedWorkouts<Key> {
  const groups = new Map<Key, PastWorkout[]>();

  for (const workout of workouts) {
    const key = keyOf(new Date(workout.startedAt));
    const group = groups.get(key);

    if (group === undefined) {
      groups.set(key, [workout]);
    } else {
      group.push(workout);
    }
  }

  return groups;
}

export const workoutsByDay = (workouts: readonly PastWorkout[]) => groupByStart(workouts, dayOf);

export const workoutsByMonth = (workouts: readonly PastWorkout[]) =>
  groupByStart(workouts, monthOf);

/** The month of the earliest workout in a newest-first list, or null when there are none. */
export function firstWorkoutMonth(workouts: readonly PastWorkout[]): Month | null {
  const first = workouts.at(-1);

  return first === undefined ? null : monthOf(new Date(first.startedAt));
}
