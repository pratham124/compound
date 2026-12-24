import {
  DEFAULT_TARGET,
  MAX_EXERCISES,
  RoutineExerciseId,
  TARGET_SETS,
  type RoutineDay,
  type RoutineDayId,
} from '../routines/routine.ts';
import { validReps, type Workout, type WorkoutSet } from './workout.ts';

type DayFromWorkout = {
  id: RoutineDayId;
  name: string;
  workout: Workout;
  newId: () => string;
};

/** A routine day holding the workout's exercises, with what was done as their targets. */
export function dayFromWorkout({ id, name, workout, newId }: DayFromWorkout): RoutineDay {
  return {
    id,
    name,
    exercises: workout.exercises.slice(0, MAX_EXERCISES).map(({ exerciseId, sets }) => ({
      id: RoutineExerciseId.parse(newId()),
      exerciseId,
      ...targetFrom(sets),
    })),
  };
}

/** One target for sets that may differ: how many were ticked, at the reps done most often. With none ticked, the sets with reps typed count instead. */
function targetFrom(sets: WorkoutSet[]) {
  const filled = sets.filter((set) => validReps(set.reps));
  const ticked = filled.filter((set) => set.done);
  const counted = ticked.length > 0 ? ticked : filled;

  if (counted.length === 0) {
    return DEFAULT_TARGET;
  }

  return {
    sets: Math.min(counted.length, TARGET_SETS.max),
    reps: mostCommon(counted.map((set) => Number(set.reps))),
  };
}

/** The value that appears most often, or the highest of those that tie. */
function mostCommon(values: number[]): number {
  const counts = new Map<number, number>();

  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  const most = Math.max(...counts.values());

  return Math.max(...values.filter((value) => counts.get(value) === most));
}
