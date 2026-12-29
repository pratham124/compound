import { Exercise } from '@compound/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { Button } from '../components/Button.tsx';
import { bundledCatalogue } from '../exercises/catalogue.ts';
import { layout } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { adjustRest, type Rest } from './rest.ts';
import { RestPill } from './RestPill.tsx';
import { WorkoutLogger } from './WorkoutLogger.tsx';
import { ExerciseRecords } from './ExerciseRecords.tsx';
import { PersonalRecordList } from './PersonalRecordList.tsx';
import {
  EditWorkoutFixture,
  PastWorkoutFixture,
  usePastWorkoutFixture,
} from './PastWorkoutFixtures.tsx';
import {
  noPersonalRecords,
  personalRecords,
  type PersonalRecords,
  type RecordSet,
} from './personalRecords.ts';
import type { LastTimes } from './lastTime.ts';
import { Workout, WorkoutSet, type WeightUnit } from './workout.ts';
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

const { exercises } = bundledCatalogue;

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
    // Eleven sets, so the last one's Best yet star sits beside a two-digit number.
    sets: Array.from({ length: 11 }, (_, index) =>
      WorkoutSet.parse({
        id: `00000000-0000-4000-8000-0000000003${String(index).padStart(2, '0')}`,
        ...(index === 10
          ? { reps: '12', weight: '99999', unit: 'kg', done: true }
          : { reps: '999', weight: '99999', unit: 'kg', done: false }),
      }),
    ),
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

const day = 1000 * 60 * 60 * 24;

const record = (
  exerciseId: string,
  weight: string,
  reps: string,
  daysAgo: number,
  unit: 'kg' | 'lb' = 'kg',
): RecordSet => ({
  exerciseId: Exercise.shape.id.parse(exerciseId),
  weight,
  reps,
  unit,
  finishedAt: Date.now() - day * daysAgo,
});

const benchId = 'Barbell_Bench_Press_-_Medium_Grip';

const demoRecords = personalRecords([
  record(benchId, '85', '1', 60),
  record(benchId, '82.5', '2', 60),
  record(benchId, '80', '3', 40),
  record(benchId, '77.5', '4', 40),
  record(benchId, '75', '5', 33),
  record(benchId, '72.5', '6', 26),
  record(benchId, '70', '8', 6),
  record(benchId, '65', '10', 13),
  record(benchId, '60', '12', 40),
  record('Barbell_Squat', '110', '5', 5),
  record('Barbell_Deadlift', '140', '3', 8),
  record('Pushups', '10', '12', 2),
  record('Pushups', '', '25', 1),
  record('Pullups', '', '12', 3),
]);

const worstRecords = personalRecords([
  ...Array.from({ length: 12 }, (_, index) =>
    record(longest.id, '99999', String(index + 1), 400, 'lb'),
  ),
  record('Barbell_Deadlift', '227.5', '1', 1),
  record('Pushups', '0.5', '12', 3),
  record('Pushups', '', '999', 2),
  record('Chin-Up', '0', '998', 400),
  ...exercises
    .slice(0, 30)
    .map((exercise, index) => record(exercise.id, String(20 + index), '8', 10 + index)),
]);

/** A rest nudged up to 100 minutes, above one nudged down to its last seconds. */
function RestFixture() {
  const { palette } = useAppearance();
  const reduceMotion = useReduceMotion();

  const [rests, setRests] = useState<Rest[]>(() => {
    const now = Date.now();

    return [
      { startedAt: now, durationMs: 6_045_000 },
      { startedAt: now - 85_000, durationMs: 105_000 },
    ];
  });

  const replace = (old: Rest, next: Rest | null) =>
    setRests((running) =>
      running.flatMap((rest) => (rest !== old ? [rest] : next === null ? [] : [next])),
    );

  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        gap: layout.cardGap,
        padding: layout.screenMargin,
        backgroundColor: palette.bg,
      }}
    >
      {rests.map((rest) => (
        <RestPill
          key={rest.startedAt}
          rest={rest}
          reduceMotion={reduceMotion}
          onAdjust={(byMs) => replace(rest, adjustRest(rest, byMs, Date.now()))}
          onEnd={() => replace(rest, null)}
        />
      ))}
    </View>
  );
}

function HomeFixture({
  selected,
  records,
  unit,
}: {
  selected: string;
  records: PersonalRecords;
  unit: WeightUnit;
}) {
  const { past } = usePastWorkoutFixture(selected);

  return (
    <TabScreen title="Train">
      <TrainHome
        disabled={false}
        starting={false}
        startingDay={null}
        onStart={() => {}}
        onStartDay={() => {}}
        past={past}
        onOpenPast={() => {}}
        onRetryPast={() => {}}
        records={records}
        unit={unit}
        onOpenRecord={() => {}}
        onSeeAllRecords={() => {}}
        routines={{ kind: 'ready', routines: [] }}
        onNewRoutine={() => {}}
        onOpenRoutine={() => {}}
        onRetryRoutines={() => {}}
      />
    </TabScreen>
  );
}

export function WorkoutFixtures() {
  const { workoutData, workoutView, exercise } = useLocalSearchParams<{
    workoutData?: string;
    workoutView?: string;
    exercise?: string;
  }>();

  const router = useRouter();
  const { palette } = useAppearance();
  const selected = workoutData ?? 'Demo';

  const initial =
    selected === 'Worst' ? worst : selected === 'Empty' ? { ...demo, exercises: [] } : demo;

  const [workout, setWorkout] = useState(initial);

  const records =
    selected === 'Worst' ? worstRecords : selected === 'Empty' ? noPersonalRecords : demoRecords;

  const recordsUnit = selected === 'Worst' ? 'lb' : 'kg';

  if (workoutView === 'home') {
    return <HomeFixture selected={selected} records={records} unit={recordsUnit} />;
  }

  if (workoutView === 'past') {
    return <PastWorkoutFixture selected={selected} />;
  }

  if (workoutView === 'edit') {
    return <EditWorkoutFixture key={selected} selected={selected} />;
  }

  if (workoutView === 'rest') {
    return <RestFixture />;
  }

  if (workoutView === 'records') {
    return <PersonalRecordList records={records} unit={recordsUnit} onOpen={() => {}} />;
  }

  if (workoutView === 'exercise-records') {
    const wanted = exercise ?? (selected === 'Worst' ? longest.id : benchId);
    const shown = exercises.find((entry) => entry.id === wanted);

    return (
      <ExerciseRecords
        name={shown?.name ?? 'Exercise unavailable'}
        records={shown === undefined ? undefined : records.get(shown.id)}
        unit={recordsUnit}
      />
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
        records={records}
      />
    </View>
  );
}
