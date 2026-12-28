import type { Exercise } from '@compound/contracts';
import { Platform, StyleSheet, View } from 'react-native';
import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TabScreen } from '../../src/components/TabScreen.tsx';
import { ExerciseSearchButton } from '../../src/exercises/ExerciseSearchButton.tsx';
import { useAppearance } from '../../src/theme/useAppearance.ts';
import { Button } from '../../src/components/Button.tsx';
import { ClayButton } from '../../src/components/ClayButton.tsx';
import { useRoutines } from '../../src/routines/RoutinesProvider.tsx';
import {
  holdFinishedWorkout,
  releaseFinishedWorkoutHold,
  useFinishedWorkoutHold,
  type FinishedWorkoutSnapshot,
} from '../../src/workout/finishedWorkoutHold.ts';
import { useWorkouts } from '../../src/workout/WorkoutProvider.tsx';
import type { WorkoutState } from '../../src/workout/useWorkoutStore.ts';
import { WorkoutLogger } from '../../src/workout/WorkoutLogger.tsx';
import { TrainHome } from '../../src/workout/TrainHome.tsx';
import type { Arrival } from '../../src/workout/trainSections/WorkoutDot.tsx';
import type { WeightUnit, Workout, WorkoutId } from '../../src/workout/workout.ts';
import type { DayToStart } from '../../src/workout/workoutFromDay.ts';

export default function TrainScreen() {
  const { palette } = useAppearance();
  const { state, reload } = useWorkouts();
  const { reload: reloadRoutines } = useRoutines();
  const held = useFinishedWorkoutHold();
  const isFocused = useIsFocused();
  const [justFinished, setJustFinished] = useState<WorkoutId | null>(null);
  const clearJustFinished = useCallback(() => setJustFinished(null), []);

  useFocusEffect(
    useCallback(() => {
      releaseFinishedWorkoutHold();
      reload();
      reloadRoutines();
    }, [reload, reloadRoutines]),
  );

  const active = state.kind === 'ready' ? state.active : null;

  useEffect(() => {
    if (active !== null && held !== null && active.id !== held.workout.id) {
      releaseFinishedWorkoutHold();
    }
  }, [active, held]);

  useEffect(() => () => releaseFinishedWorkoutHold(), []);

  const shown = shownWorkout(state, held);

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      {shown !== null ? (
        <ActiveWorkout
          workout={shown.workout}
          unit={shown.unit}
          held={shown.held}
          onFinished={setJustFinished}
        />
      ) : (
        <NoActiveWorkout
          onScreen={isFocused}
          arrival={
            justFinished === null
              ? null
              : { id: justFinished, visible: isFocused, onShown: clearJustFinished }
          }
        />
      )}
    </View>
  );
}

type ShownWorkout = { workout: Workout; unit: WeightUnit; held: boolean };

function shownWorkout(
  state: WorkoutState,
  held: FinishedWorkoutSnapshot | null,
): ShownWorkout | null {
  if (state.kind === 'ready' && state.active !== null) {
    return { workout: state.active, unit: state.unit, held: false };
  }

  if (held !== null) {
    return { workout: held.workout, unit: held.unit, held: true };
  }

  return null;
}

type ActiveWorkoutProps = ShownWorkout & { onFinished: (id: WorkoutId) => void };

function ActiveWorkout({ workout, unit, held, onFinished }: ActiveWorkoutProps) {
  const router = useRouter();
  const isFocused = useIsFocused();
  const workouts = useWorkouts();
  const [finishing, setFinishing] = useState(false);

  async function finish() {
    setFinishing(true);
    holdFinishedWorkout({ workout, unit });

    try {
      const id = await workouts.finish();

      if (id === null) {
        releaseFinishedWorkoutHold();
        setFinishing(false);

        return;
      }

      onFinished(id);
      router.push({ pathname: '/train/workout-finished', params: { id } });
    } catch (caught) {
      releaseFinishedWorkoutHold();
      setFinishing(false);
      throw caught;
    }
  }

  function addExercise() {
    router.push('/train/add-exercise');
  }

  return (
    <WorkoutLogger
      workout={workout}
      unit={unit}
      error={workouts.error}
      finishing={finishing || held}
      onEdit={workouts.edit}
      onRemove={workouts.remove}
      onRetry={workouts.retry}
      onFinish={() => void finish()}
      onAddExercise={addExercise}
      // Only jump to a card once the Add exercise sheet has closed and Train is showing again.
      focus={isFocused ? workouts.focus : null}
      onFocusHandled={workouts.clearFocus}
      lastTimes={workouts.lastTimes}
      records={workouts.records}
    />
  );
}

type NoActiveWorkoutProps = { onScreen: boolean; arrival: Arrival | null };

function NoActiveWorkout({ onScreen, arrival }: NoActiveWorkoutProps) {
  const { palette } = useAppearance();
  const router = useRouter();
  const { state, error, saving, reload, start, past, records } = useWorkouts();
  const routines = useRoutines();
  // What was last started from here, so its own button shows it's busy and Retry starts the same thing. Null is an empty workout.
  const [chosen, setChosen] = useState<DayToStart | null>(null);

  const openRecord = useCallback(
    (id: Exercise['id']) => router.push({ pathname: '/train/records/[id]', params: { id } }),
    [router],
  );

  const seeAllRecords = useCallback(() => router.push('/train/records'), [router]);

  function startWorkout(from: DayToStart | null) {
    setChosen(from);
    void start(from ?? undefined);
  }

  function newRoutine() {
    routines.openDraft();
    router.push('/train/new-routine');
  }

  return (
    <SafeAreaView edges={Platform.OS === 'android' ? ['top'] : []} style={styles.screen}>
      <TabScreen title="Train" trailing={<ExerciseSearchButton />}>
        {state.kind === 'failed' ? (
          <ClayButton fit="block" label="Could not open workouts. Retry" onPress={reload} />
        ) : null}
        {error ? (
          <Button
            palette={palette}
            label="Could not save the workout. Retry"
            variant="quiet"
            onPress={() => startWorkout(chosen)}
          />
        ) : null}
        <TrainHome
          onScreen={onScreen}
          starting={saving && chosen === null}
          startingDay={saving && chosen !== null ? chosen.day.id : null}
          disabled={state.kind !== 'ready'}
          onStart={() => startWorkout(null)}
          onStartDay={startWorkout}
          routines={routines.state}
          onNewRoutine={newRoutine}
          onOpenRoutine={(routine) =>
            router.push({ pathname: '/train/routine', params: { id: routine.id } })
          }
          onRetryRoutines={routines.reload}
          past={past}
          onOpenPast={(day) =>
            router.push({ pathname: '/train/workouts', params: day === null ? {} : { day } })
          }
          onRetryPast={reload}
          arrival={arrival}
          records={records}
          unit={state.kind === 'ready' ? state.unit : 'kg'}
          onOpenRecord={openRecord}
          onSeeAllRecords={seeAllRecords}
        />
      </TabScreen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1 } });
