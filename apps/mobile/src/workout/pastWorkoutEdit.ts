import type { Exercise } from '@compound/contracts';

import { pickExercise, type Pick } from './pickExercise.ts';
import {
  validReps,
  validSet,
  type WeightUnit,
  type Workout,
  type WorkoutExerciseId,
  type WorkoutSetId,
} from './workout.ts';
import { applyWorkoutEdit, type WorkoutEdit } from './workoutEdit.ts';

/** Other exercises keep their identity, so their memoised cards don't redraw. */
function withTicked(workout: Workout, setId: WorkoutSetId): Workout {
  return {
    ...workout,
    exercises: workout.exercises.map((exercise) =>
      exercise.sets.some((set) => set.id === setId)
        ? {
            ...exercise,
            sets: exercise.sets.map((set) => (set.id === setId ? { ...set, done: true } : set)),
          }
        : exercise,
    ),
  };
}

/** `applyWorkoutEdit` for a finished workout. A set added to one starts ticked: an unticked set doesn't count and never uploads, so it would quietly go missing. */
export function applyPastWorkoutEdit(workout: Workout, edit: WorkoutEdit): Workout | null {
  const edited = applyWorkoutEdit(workout, edit);

  return edited === null || edit.kind !== 'add-set' ? edited : withTicked(edited, edit.setId);
}

/** `pickExercise` for a finished workout, with the new exercise's set ticked. */
export function pickPastWorkoutExercise(
  workout: Workout,
  exerciseId: Exercise['id'],
  unit: WeightUnit,
  ids: { exercise: WorkoutExerciseId; set: WorkoutSetId },
): Pick {
  const picked = pickExercise(workout, exerciseId, unit, ids);

  return picked.kind === 'added'
    ? { kind: 'added', workout: withTicked(picked.workout, ids.set) }
    : picked;
}

export type IncompleteSet = {
  exerciseId: Exercise['id'];
  /** Its place on the card, from 1. */
  number: number;
  problem: 'reps' | 'weight';
};

/** The first ticked set that can't be saved as it is, or null when they all can. */
export function firstIncompleteSet(workout: Workout): IncompleteSet | null {
  for (const { exerciseId, sets } of workout.exercises) {
    const index = sets.findIndex((set) => set.done && !validSet(set));
    const set = sets[index];

    if (set !== undefined) {
      return { exerciseId, number: index + 1, problem: validReps(set.reps) ? 'weight' : 'reps' };
    }
  }

  return null;
}
