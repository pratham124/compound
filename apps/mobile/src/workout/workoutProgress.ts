import type { WeightUnit, Workout, WorkoutExercise, WorkoutSetId } from './workout.ts';

export function upNextSet(workout: Workout): WorkoutSetId | null {
  for (const exercise of workout.exercises) {
    const set = exercise.sets.find((candidate) => !candidate.done);

    if (set !== undefined) {
      return set.id;
    }
  }

  return null;
}

/** The one set left to tick, when ticking it finishes the workout. */
export function finalSet(workout: Workout): WorkoutSetId | null {
  const remaining = workout.exercises.flatMap((exercise) =>
    exercise.sets.filter((set) => !set.done),
  );

  return remaining.length === 1 && remaining[0] !== undefined ? remaining[0].id : null;
}

export function totalSets(workout: Workout): number {
  return workout.exercises.reduce((count, exercise) => count + exercise.sets.length, 0);
}

export function addEmptySet(
  exercise: WorkoutExercise,
  unit: WeightUnit,
  setId: WorkoutSetId,
): WorkoutExercise {
  return {
    ...exercise,
    sets: [...exercise.sets, { id: setId, reps: '', weight: '', unit, done: false }],
  };
}
