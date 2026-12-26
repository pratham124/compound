import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import { ExercisePicker } from '../../src/exercises/ExercisePicker.tsx';
import { useWorkouts } from '../../src/workout/WorkoutProvider.tsx';
import { catalogueIdsIn } from '../../src/workout/pickExercise.ts';

export default function AddExerciseScreen() {
  const { state, addExercise } = useWorkouts();
  const router = useRouter();

  const added = useMemo(
    () =>
      state.kind === 'ready' && state.active !== null
        ? catalogueIdsIn(state.active)
        : new Set<never>(),
    [state],
  );

  return (
    <ExercisePicker
      inWorkout={added}
      onClose={() => router.back()}
      onPick={(exerciseId) => {
        addExercise(exerciseId);
        router.back();
      }}
    />
  );
}
