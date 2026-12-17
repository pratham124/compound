import { z } from 'zod';

import { Exercise } from './exercises.ts';
import { UuidV7 } from './sync.ts';
import { MAX_REPS_PER_SET } from './workouts.ts';

export const SYNC_KIND_ROUTINE = 'routine';

export const ROUTINE_NAME_MAX = 60;
export const MAX_DAYS_PER_ROUTINE = 14;
export const MAX_EXERCISES_PER_DAY = 50;
export const TARGET_SETS = { min: 1, max: 10 } as const;
export const TARGET_REPS = { min: 1, max: MAX_REPS_PER_SET } as const;

const Name = z.string().trim().min(1, 'A name must not be blank').max(ROUTINE_NAME_MAX);

export const RoutineDayExercise = z.object({
  id: UuidV7,
  exerciseId: Exercise.shape.id.and(z.string().max(100)),
  sets: z.number().int().min(TARGET_SETS.min).max(TARGET_SETS.max),
  reps: z.number().int().min(TARGET_REPS.min).max(TARGET_REPS.max),
});

export const RoutineDay = z.object({
  id: UuidV7,
  name: Name,
  exercises: z.array(RoutineDayExercise).max(MAX_EXERCISES_PER_DAY),
});

/** A routine as the phone uploads it and the server sends it down: its name, then its days in order. */
export const RoutineBody = z
  .object({
    name: Name,
    days: z.array(RoutineDay).min(1).max(MAX_DAYS_PER_ROUTINE),
  })
  .superRefine((routine, context) => {
    const ids = routine.days.flatMap((day) => [
      day.id,
      ...day.exercises.map((exercise) => exercise.id),
    ]);

    if (new Set(ids).size !== ids.length) {
      context.addIssue({ code: 'custom', message: 'A day or exercise id appears twice' });
    }
  });

export type RoutineBody = z.infer<typeof RoutineBody>;
