import { Exercise } from '@compound/contracts';
import { useLocalSearchParams } from 'expo-router';

import { useCatalogue } from '../../../src/exercises/CustomExercisesProvider.tsx';
import { ExerciseRecords } from '../../../src/workout/ExerciseRecords.tsx';
import { useWorkouts } from '../../../src/workout/WorkoutProvider.tsx';

export default function ExerciseRecordsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { records, state } = useWorkouts();
  const catalogue = useCatalogue();
  const exerciseId = Exercise.shape.id.safeParse(id);
  const name = exerciseId.success ? catalogue.find(exerciseId.data)?.name : undefined;
  const exerciseRecords = exerciseId.success ? records.get(exerciseId.data) : undefined;

  return (
    <ExerciseRecords
      name={name ?? 'Exercise unavailable'}
      records={exerciseRecords}
      unit={state.kind === 'ready' ? state.unit : 'kg'}
    />
  );
}
