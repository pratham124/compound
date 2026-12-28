import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { MissingRoutine } from '../../src/routines/MissingRoutine.tsx';
import { DayPage } from '../../src/routines/RoutinePages.tsx';
import { useRoutines } from '../../src/routines/RoutinesProvider.tsx';
import type { DayToStart } from '../../src/workout/workoutFromDay.ts';
import { useWorkouts } from '../../src/workout/WorkoutProvider.tsx';

export default function RoutineDayScreen() {
  const params = useLocalSearchParams<{ routine: string; day: string }>();
  const router = useRouter();
  const { state } = useRoutines();
  const workouts = useWorkouts();
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);

  const routine =
    state.kind === 'ready'
      ? state.routines.find((candidate) => candidate.id === params.routine)
      : undefined;

  const day = routine?.days.find((candidate) => candidate.id === params.day);

  if (routine === undefined || day === undefined) {
    return <MissingRoutine loading={state.kind === 'loading'} />;
  }

  const blocked =
    workouts.state.kind !== 'ready'
      ? 'Opening workouts…'
      : workouts.state.active === null
        ? null
        : 'Finish the workout in progress first.';

  async function start(chosen: DayToStart) {
    setStarting(true);
    setFailed(false);
    const started = await workouts.start(chosen);

    if (started) {
      router.dismissTo('/train');
    } else {
      setFailed(true);
      setStarting(false);
    }
  }

  return (
    <>
      <Stack.Screen options={{ headerBackTitle: routine.name }} />
      <DayPage
        routine={routine}
        day={day}
        starting={starting}
        failed={failed}
        blocked={blocked}
        onOpenExercise={(id) =>
          router.push({ pathname: '/exercises/[id]', params: { id, from: 'routine-day' } })
        }
        onStart={() => void start({ routine, day })}
      />
    </>
  );
}
