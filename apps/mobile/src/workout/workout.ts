import { Exercise, MAX_REPS_PER_SET } from '@compound/contracts';
import { z } from 'zod';

import { RoutineDayId, RoutineId } from '../routines/routine.ts';

export const WeightUnit = z.enum(['kg', 'lb']);

export type WeightUnit = z.infer<typeof WeightUnit>;

export const WorkoutId = z.uuid().brand<'WorkoutId'>();

export type WorkoutId = z.infer<typeof WorkoutId>;

export const WorkoutExerciseId = z.uuid().brand<'WorkoutExerciseId'>();

export type WorkoutExerciseId = z.infer<typeof WorkoutExerciseId>;

export const WorkoutSetId = z.uuid().brand<'WorkoutSetId'>();

export type WorkoutSetId = z.infer<typeof WorkoutSetId>;

export const WorkoutSet = z.object({
  id: WorkoutSetId,
  reps: z.string(),
  weight: z.string(),
  unit: WeightUnit,
  done: z.boolean(),
});

export type WorkoutSet = z.infer<typeof WorkoutSet>;

export const WorkoutExercise = z.object({
  id: WorkoutExerciseId,
  exerciseId: Exercise.shape.id,
  sets: z.array(WorkoutSet),
});

export type WorkoutExercise = z.infer<typeof WorkoutExercise>;

/** The routine day a workout was started from, named as it was then, so renaming or removing the day later doesn't change the workout. */
export const WorkoutRoutineDay = z.object({
  routineId: RoutineId,
  dayId: RoutineDayId,
  routineName: z.string(),
  dayName: z.string(),
});

export type WorkoutRoutineDay = z.infer<typeof WorkoutRoutineDay>;

export const Workout = z.object({
  id: WorkoutId,
  startedAt: z.number().int().nonnegative(),
  finishedAt: z.number().int().nonnegative().nullable(),
  /** Null for an empty workout, and for one saved before this was kept. */
  routineDay: WorkoutRoutineDay.nullable().default(null),
  exercises: z.array(WorkoutExercise),
});

export type Workout = z.infer<typeof Workout>;

const WHOLE_NUMBER = /^\d+$/;
const DECIMAL = /^\d+(?:[.,]\d+)?$/;
const MAX_WEIGHT = 99999;

export const POUNDS_PER_KG = 2.2046226218;

function weightNumber(weight: string): number | null {
  return DECIMAL.test(weight) ? Number(weight.replace(',', '.')) : null;
}

export function validReps(reps: string) {
  return WHOLE_NUMBER.test(reps) && Number(reps) >= 1 && Number(reps) <= MAX_REPS_PER_SET;
}

// Blank means bodyweight, which is allowed.
function validWeight(weight: string) {
  if (weight.trim() === '') {
    return true;
  }

  const number = weightNumber(weight);

  return number !== null && number <= MAX_WEIGHT;
}

export function validSet(set: WorkoutSet) {
  return validReps(set.reps) && validWeight(set.weight);
}

/** A valid set's weight as a number, or null for bodyweight. */
export function setWeight(set: Pick<WorkoutSet, 'weight'>): number | null {
  return set.weight.trim() === '' ? null : weightNumber(set.weight);
}

export type ShownWeight = { weight: string; unit: WeightUnit };

/** The weight to show and edit for a set. A half-typed weight like `22.` can't be converted, so it stays in the unit it was typed in. */
export function shownWeight(set: WorkoutSet, unit: WeightUnit): ShownWeight {
  return weightIn(set, unit);
}

/** A typed weight in `unit`, converted to the nearest 0.5 when it was typed in the other unit. */
export function weightIn(typed: ShownWeight, unit: WeightUnit): ShownWeight {
  if (typed.weight.trim() === '' || typed.unit === unit) {
    return { weight: typed.weight, unit };
  }

  const weight = weightNumber(typed.weight);

  if (weight === null) {
    return { weight: typed.weight, unit: typed.unit };
  }

  // Gym plates and dumbbells go in steps of 0.5 at the finest, so an exact conversion like 22.05 isn't loadable.
  return {
    weight: String(
      Math.round((unit === 'lb' ? weight * POUNDS_PER_KG : weight / POUNDS_PER_KG) * 2) / 2,
    ),
    unit,
  };
}

export function completedSets(workout: Workout) {
  return workout.exercises.reduce(
    (total, exercise) => total + exercise.sets.filter((set) => set.done).length,
    0,
  );
}
