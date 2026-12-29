import { useLocalSearchParams, useRouter } from 'expo-router';

import { useNow } from '../../src/today/useNow.ts';
import { DayKey } from '../../src/workout/pastWorkouts.ts';
import { PastWorkouts } from '../../src/workout/PastWorkoutsView.tsx';
import { useWorkouts } from '../../src/workout/WorkoutProvider.tsx';

export default function PastWorkoutsScreen() {
  const day = DayKey.safeParse(useLocalSearchParams<{ day?: string }>().day);
  const { past, state, findWorkout, reload } = useWorkouts();
  const router = useRouter();

  return (
    <PastWorkouts
      past={state.kind === 'failed' ? state : past}
      now={useNow()}
      unit={state.kind === 'ready' ? state.unit : 'kg'}
      initialDay={day.success ? day.data : null}
      find={findWorkout}
      onRetry={reload}
      onEdit={(id) => router.push({ pathname: '/train/edit-workout', params: { id } })}
    />
  );
}
