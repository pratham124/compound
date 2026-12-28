import type { Routine, RoutineDay } from '../routines/routine.ts';
import {
  WorkoutExerciseId,
  WorkoutSetId,
  type WeightUnit,
  type Workout,
  type WorkoutId,
} from './workout.ts';

/** A day to start, and the routine it's in. */
export type DayToStart = { routine: Pick<Routine, 'id' | 'name'>; day: RoutineDay };

type WorkoutFromDay = DayToStart & {
  id: WorkoutId;
  startedAt: number;
  unit: WeightUnit;
  newId: () => string;
};

/** A new workout holding the day's exercises, each with its target sets waiting to be ticked at the target reps. */
export function workoutFromDay({
  id,
  startedAt,
  routine,
  day,
  unit,
  newId,
}: WorkoutFromDay): Workout {
  return {
    id,
    startedAt,
    finishedAt: null,
    routineDay: {
      routineId: routine.id,
      dayId: day.id,
      routineName: routine.name,
      dayName: day.name,
    },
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
