import type { Routine, RoutineDay, RoutineDayId } from '../routines/routine.ts';
import { dayOf, type PastWorkout } from './pastWorkouts.ts';

/** A day and its place in the routine's order, from 1. */
type NextDay = { day: RoutineDay; number: number };

// Ids are UUIDv7, so two workouts finished in the same millisecond still have one order.
function finishedLater(workout: PastWorkout, other: PastWorkout) {
  return workout.finishedAt === other.finishedAt
    ? workout.id > other.id
    : workout.finishedAt > other.finishedAt;
}

/**
 * The day to do next: the one after the day finished most recently in the routine, wrapping round, or the first day when
 * none has been. Only days still in the routine count, so removing the last finished one falls back to the one before it.
 * Null only for a routine with no days.
 */
export function nextWorkoutDay(routine: Routine, workouts: readonly PastWorkout[]): NextDay | null {
  const places = new Map<RoutineDayId, number>(routine.days.map(({ id }, index) => [id, index]));
  let latest: { index: number; workout: PastWorkout } | null = null;

  for (const workout of workouts) {
    if (workout.routineDay === null || workout.routineDay.routineId !== routine.id) {
      continue;
    }

    const index = places.get(workout.routineDay.dayId);

    if (index !== undefined && (latest === null || finishedLater(workout, latest.workout))) {
      latest = { index, workout };
    }
  }

  const index = latest === null ? 0 : (latest.index + 1) % routine.days.length;
  const day = routine.days[index];

  return day === undefined ? null : { day, number: index + 1 };
}

/**
 * The name of the routine's day finished most recently today, by when it finished on this phone's clock, or null when none
 * was. A day since taken out of the routine still counts: it was today's workout.
 */
export function workoutFinishedToday(
  routine: Routine,
  workouts: readonly PastWorkout[],
  now: Date,
): string | null {
  let latest: { dayName: string; workout: PastWorkout } | null = null;

  for (const workout of workouts) {
    if (
      workout.routineDay?.routineId === routine.id &&
      (latest === null || finishedLater(workout, latest.workout))
    ) {
      latest = { dayName: workout.routineDay.dayName, workout };
    }
  }

  return latest !== null && dayOf(new Date(latest.workout.finishedAt)) === dayOf(now)
    ? latest.dayName
    : null;
}
