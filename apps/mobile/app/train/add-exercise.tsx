import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';

import { ExercisePicker } from '../../src/exercises/ExercisePicker.tsx';
import { usePastWorkoutDraft } from '../../src/workout/PastWorkoutDraftProvider.tsx';
import { useWorkouts } from '../../src/workout/WorkoutProvider.tsx';
import { catalogueIdsIn } from '../../src/workout/pickExercise.ts';

/** Adds to the workout in progress, or with `to=past-workout` to the finished one open in the editor. */
export default function AddExerciseScreen() {
  const toPast = useLocalSearchParams<{ to?: string }>().to === 'past-workout';
  const { state, addExercise } = useWorkouts();
  const past = usePastWorkoutDraft();
  const router = useRouter();
  const active = state.kind === 'ready' ? state.active : null;
  const workout = toPast ? past.draft : active;

  const added = useMemo(
    () => (workout === null ? new Set<never>() : catalogueIdsIn(workout)),
    [workout],
  );

  return (
    <ExercisePicker
      inWorkout={added}
      onClose={() => router.back()}
      onPick={(exerciseId) => {
        if (!toPast) {
          addExercise(exerciseId);
        } else if (state.kind === 'ready') {
          past.addExercise(exerciseId, state.unit);
        }

        router.back();
      }}
    />
  );
}
