import type { RoutineDay } from '../routines/routine.ts';
import {
  WorkoutExerciseId,
  WorkoutSetId,
  type WeightUnit,
  type Workout,
  type WorkoutId,
} from './workout.ts';

type WorkoutFromDay = {
  id: WorkoutId;
  startedAt: number;
  day: RoutineDay;
  unit: WeightUnit;
  newId: () => string;
};

/** A new workout holding the day's exercises, each with its target sets waiting to be ticked at the target reps. */
export function workoutFromDay({ id, startedAt, day, unit, newId }: WorkoutFromDay): Workout {
  return {
    id,
    startedAt,
    finishedAt: null,
    exercises: day.exercises.map((exercise) => ({
      id: WorkoutExerciseId.parse(newId()),
      exerciseId: exercise.exerciseId,
      sets: Array.from({ length: exercise.sets }, () => ({
        id: WorkoutSetId.parse(newId()),
        reps: String(exercise.reps),
        weight: '',
        unit,
        done: false,
      })),
    })),
  };
}
