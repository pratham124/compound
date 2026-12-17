import { Exercise } from '@compound/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '../components/Button.tsx';
import { exercises } from '../exercises/catalogue.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { WorkoutLogger } from './WorkoutLogger.tsx';
import type { LastTimes } from './lastTime.ts';
import { Workout, WorkoutSet } from './workout.ts';
import { TrainHome } from './TrainHome.tsx';
import { applyWorkoutEdit } from './workoutEdit.ts';
import { removeWorkoutItem } from './workoutRemoval.ts';
import { TabScreen } from '../components/TabScreen.tsx';

const demo = Workout.parse({
  id: '00000000-0000-4000-8000-000000000003',
  startedAt: Date.now() - 1000 * 1450,
  finishedAt: null,
  exercises: [
    {
      id: '00000000-0000-4000-8000-000000000004',
      exerciseId: 'Barbell_Bench_Press_-_Medium_Grip',
      sets: [
        {
          id: '00000000-0000-4000-8000-000000000005',
          reps: '8',
          weight: '72.5',
          unit: 'kg',
          done: true,
        },
        {
          id: '00000000-0000-4000-8000-000000000006',
          reps: '7',
          weight: '72.5',
          unit: 'kg',
          done: false,
        },
      ],
    },
  ],
});

const longest = exercises.reduce(
  (found, exercise) => (exercise.name.length > found.name.length ? exercise : found),
  exercises[0] ?? { id: Exercise.shape.id.parse('none'), name: '' },
);

const worst: Workout = {
  ...demo,
  startedAt: Date.now() - 1000 * 360000,
  exercises: demo.exercises.map((exercise) => ({
    ...exercise,
    exerciseId: longest.id,
    sets: exercise.sets.map((set) => ({ ...set, reps: '999', weight: '99999', done: false })),
  })),
};

const lastSet = (weight: string, reps: string, unit: 'kg' | 'lb' = 'kg') =>
  WorkoutSet.parse({ id: '00000000-0000-4000-8000-000000000009', reps, weight, unit, done: true });

const demoLastTimes: LastTimes = new Map([
  [
    Exercise.shape.id.parse('Barbell_Bench_Press_-_Medium_Grip'),
    {
      finishedAt: Date.now() - 1000 * 60 * 60 * 24 * 4,
      sets: [lastSet('70', '8'), lastSet('70', '8'), lastSet('70', '7')],
    },
  ],
]);

const worstLastTimes: LastTimes = new Map([
  [
    longest.id,
    {
      finishedAt: Date.now() - 1000 * 60 * 60 * 24 * 400,
      sets: [
        lastSet('99999', '999', 'lb'),
        lastSet('', '999'),
        lastSet('99999', '1'),
        lastSet('22.5', '12'),
        lastSet('', '1'),
        lastSet('99999', '998', 'lb'),
      ],
    },
  ],
]);

export function WorkoutFixtures() {
  const { workoutData, workoutView } = useLocalSearchParams<{
    workoutData?: string;
    workoutView?: string;
  }>();

  const router = useRouter();
  const { palette } = useAppearance();
  const selected = workoutData ?? 'Demo';

  const initial =
    selected === 'Worst' ? worst : selected === 'Empty' ? { ...demo, exercises: [] } : demo;

  const [workout, setWorkout] = useState(initial);

  if (workoutView === 'home') {
    return (
      <TabScreen title="Train">
        <TrainHome
          disabled={false}
          starting={false}
          onStart={() => {}}
          routines={{ kind: 'ready', routines: [] }}
          onNewRoutine={() => {}}
          onOpenRoutine={() => {}}
          onRetryRoutines={() => {}}
        />
      </TabScreen>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {['Demo', 'Worst', 'Empty'].map((label) => (
          <Button
            key={label}
            palette={palette}
            label={`Workout ${label}`}
            variant="quiet"
            onPress={() => {
              router.setParams({ workoutData: label });
              setWorkout(
                label === 'Worst' ? worst : label === 'Empty' ? { ...demo, exercises: [] } : demo,
              );
            }}
          />
        ))}
      </View>
      <WorkoutLogger
        workout={workout}
        unit="kg"
        error={selected === 'Worst'}
        finishing={false}
        onEdit={(edit) => setWorkout((current) => applyWorkoutEdit(current, edit) ?? current)}
        onRemove={(removal) =>
          setWorkout((current) => removeWorkoutItem(current, removal) ?? current)
        }
        onRetry={() => {}}
        onFinish={() => {}}
        onAddExercise={() => {}}
        focus={null}
        onFocusHandled={() => {}}
        lastTimes={selected === 'Worst' ? worstLastTimes : demoLastTimes}
      />
    </View>
  );
}
