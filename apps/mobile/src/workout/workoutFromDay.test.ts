import { RoutineDay, RoutineId, TARGET_REPS } from '../routines/routine.ts';
import { validSet, WorkoutId } from './workout.ts';
import { workoutFromDay } from './workoutFromDay.ts';

const day = RoutineDay.parse({
  id: '00000000-0000-7000-8000-000000000001',
  name: 'Push',
  exercises: [
    {
      id: '00000000-0000-7000-8000-000000000002',
      exerciseId: 'Barbell_Bench_Press_-_Medium_Grip',
      sets: 3,
      reps: 8,
    },
    { id: '00000000-0000-7000-8000-000000000003', exerciseId: 'Pushups', sets: 1, reps: 20 },
  ],
});

const routine = {
  id: RoutineId.parse('00000000-0000-7000-8000-000000000009'),
  name: 'Push pull legs',
};

function counter() {
  let n = 100;

  return () => `00000000-0000-7000-8000-000000000${n++}`;
}

it("fills a new workout with the day's names and its exercises in order, one unticked set per target set with the target reps and no weight", () => {
  const workout = workoutFromDay({
    id: WorkoutId.parse('00000000-0000-7000-8000-000000000099'),
    startedAt: 5000,
    routine,
    day,
    unit: 'lb',
    newId: counter(),
  });

  expect(workout).toMatchObject({
    startedAt: 5000,
    finishedAt: null,
    routineDay: {
      routineId: '00000000-0000-7000-8000-000000000009',
      dayId: '00000000-0000-7000-8000-000000000001',
      routineName: 'Push pull legs',
      dayName: 'Push',
    },
  });
  expect(
    workout.exercises.map((exercise) => [
      exercise.exerciseId,
      exercise.sets.map((set) => [set.reps, set.weight, set.unit, set.done]),
    ]),
  ).toEqual([
    [
      'Barbell_Bench_Press_-_Medium_Grip',
      [
        ['8', '', 'lb', false],
        ['8', '', 'lb', false],
        ['8', '', 'lb', false],
      ],
    ],
    ['Pushups', [['20', '', 'lb', false]]],
  ]);
  expect(
    new Set([
      ...workout.exercises.map((exercise) => exercise.id),
      ...workout.exercises.flatMap((exercise) => exercise.sets.map((set) => set.id)),
    ]).size,
  ).toBe(6);
});

it("pre-fills sets the logger accepts at the highest target, and a day can't hold a target above it", () => {
  const highest = RoutineDay.parse({
    id: '00000000-0000-7000-8000-000000000001',
    name: 'Reps',
    exercises: [
      {
        id: '00000000-0000-7000-8000-000000000002',
        exerciseId: 'Pushups',
        sets: 2,
        reps: TARGET_REPS.max,
      },
    ],
  });

  const workout = workoutFromDay({
    id: WorkoutId.parse('00000000-0000-7000-8000-000000000099'),
    startedAt: 5000,
    routine,
    day: highest,
    unit: 'kg',
    newId: counter(),
  });

  const sets = workout.exercises.flatMap((exercise) => exercise.sets);

  expect(sets.map((set) => set.reps)).toEqual(['999', '999']);
  expect(sets.every(validSet)).toBe(true);
  expect(
    RoutineDay.safeParse({
      ...highest,
      exercises: [{ ...highest.exercises[0], reps: TARGET_REPS.max + 1 }],
    }).success,
  ).toBe(false);
});
