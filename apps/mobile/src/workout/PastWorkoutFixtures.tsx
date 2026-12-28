import { useCallback, useMemo } from 'react';

import { bundledCatalogue } from '../exercises/catalogue.ts';
import { useNow } from '../today/useNow.ts';
import { PastWorkout, type PastWorkoutsState } from './pastWorkouts.ts';
import { PastWorkouts } from './PastWorkouts.tsx';
import { Workout } from './workout.ts';

let nextId = 0;

function fixtureId() {
  nextId += 1;

  return `00000000-0000-4000-9000-${String(nextId).padStart(12, '0')}`;
}

type FixtureSet = { weight: string; reps: string; unit?: 'kg' | 'lb'; done?: boolean };

type FixtureExercise = { exerciseId: string; sets: FixtureSet[] };

type FixtureTime = { daysAgo: number; hour: number; minutes: number };

type FixtureNames = { routineName: string; dayName: string };

function finished(
  { daysAgo, hour, minutes }: FixtureTime,
  logged: FixtureExercise[],
  names: FixtureNames | null = null,
) {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour);
  const startedAt = Math.min(day.getTime(), now.getTime());

  return Workout.parse({
    id: fixtureId(),
    startedAt,
    finishedAt: startedAt + minutes * 60_000,
    routineDay:
      names === null
        ? null
        : {
            routineId: '00000000-0000-7000-8000-000000000001',
            dayId: '00000000-0000-7000-8000-000000000002',
            ...names,
          },
    exercises: logged.map(({ exerciseId, sets }) => ({
      id: fixtureId(),
      exerciseId,
      sets: sets.map((set) => ({ id: fixtureId(), unit: 'kg', done: true, ...set })),
    })),
  });
}

const upper: FixtureExercise[] = [
  {
    exerciseId: 'Barbell_Bench_Press_-_Medium_Grip',
    sets: ['8', '8', '7'].map((reps) => ({ weight: '70', reps })),
  },
  { exerciseId: 'Pullups', sets: ['10', '8'].map((reps) => ({ weight: '', reps })) },
];

const lower: FixtureExercise[] = [
  { exerciseId: 'Barbell_Squat', sets: ['5', '5'].map((reps) => ({ weight: '110', reps })) },
  { exerciseId: 'Barbell_Deadlift', sets: [{ weight: '140', reps: '3' }] },
];

function demoWorkouts() {
  return [0, 2, 4, 5, 9, 12, 16, 19, 23, 30, 33, 37, 41, 48, 55, 62, 70].map((daysAgo, index) =>
    finished(
      { daysAgo, hour: 18, minutes: 44 + ((index * 7) % 12) },
      index % 2 === 0 ? upper : lower,
      // Every third was an empty workout.
      index % 3 === 2
        ? null
        : { routineName: 'Upper/lower', dayName: index % 2 === 0 ? 'Upper' : 'Lower' },
    ),
  );
}

/** Today has a very long workout, one with nothing logged, one never ticked and one the catalogue has lost; then one every day for two years. */
function worstWorkouts() {
  const longestNames = [...bundledCatalogue.exercises]
    .sort((a, b) => b.name.length - a.name.length)
    .slice(0, 8);

  const twentySets = Array.from({ length: 20 }, (_, index): FixtureSet =>
    index % 2 === 0 ? { weight: '99999', reps: '999' } : { weight: '', reps: '999' },
  );

  const today = { daysAgo: 0, hour: 0 };

  const longest = {
    routineName: 'Push/pull/legs-Hypertrophieblock-mit-zwölf-Wochen-Laufzeit✨',
    dayName: 'Oberkörper-Hypertrophie mit Schwerpunkt Rücken und Schultern',
  };

  return [
    finished(
      { ...today, minutes: 100 * 60 + 59 },
      longestNames.map(({ id }) => ({ exerciseId: id, sets: twentySets })),
      longest,
    ),
    finished({ ...today, minutes: 0 }, []),
    finished({ ...today, minutes: 0 }, [], longest),
    finished({ ...today, minutes: 1 }, [
      { exerciseId: 'Pushups', sets: [{ weight: '', reps: '12', done: false }] },
    ]),
    finished({ ...today, minutes: 60 }, [
      { exerciseId: 'No_Longer_In_The_Catalogue', sets: [{ weight: '0.5', reps: '1' }] },
    ]),
    ...Array.from({ length: 730 }, (_, index) =>
      finished({ daysAgo: index + 1, hour: 23, minutes: 61 }, lower),
    ),
  ];
}

type PastFixture = { past: PastWorkoutsState; saved: readonly Workout[] };

function fixture(selected: string): PastFixture {
  if (selected === 'Loading') {
    return { past: { kind: 'loading' }, saved: [] };
  }

  if (selected === 'Failed') {
    return { past: { kind: 'failed' }, saved: [] };
  }

  const saved = selected === 'Worst' ? worstWorkouts() : selected === 'Empty' ? [] : demoWorkouts();

  const workouts = saved.map((workout) =>
    PastWorkout.parse({
      ...workout,
      exerciseIds: workout.exercises.map((exercise) => exercise.exerciseId),
    }),
  );

  return { past: { kind: 'ready', workouts }, saved };
}

/** Finished workouts for the dev fixtures. `selected` is Demo, Worst, Empty, Loading or Failed. */
export function usePastWorkoutFixture(selected: string) {
  const { past, saved } = useMemo(() => fixture(selected), [selected]);

  const find = useCallback(
    async (id: Workout['id']) => saved.find((workout) => workout.id === id) ?? null,
    [saved],
  );

  return { past, find };
}

/** Dev only: `compound://dev-fixtures?fixture=workout&workoutView=past&workoutData=Worst` */
export function PastWorkoutFixture({ selected }: { selected: string }) {
  const { past, find } = usePastWorkoutFixture(selected);

  return (
    <PastWorkouts
      key={selected}
      past={past}
      now={useNow()}
      unit={selected === 'Worst' ? 'lb' : 'kg'}
      initialDay={null}
      find={find}
      onRetry={() => {}}
    />
  );
}
