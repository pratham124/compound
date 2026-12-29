import { Exercise } from '@compound/contracts';

import {
  applyPastWorkoutEdit,
  firstIncompleteSet,
  pickPastWorkoutExercise,
} from './pastWorkoutEdit.ts';
import { Workout, WorkoutExerciseId, WorkoutSetId } from './workout.ts';

const card = WorkoutExerciseId.parse('00000000-0000-4000-8000-000000000002');
const added = WorkoutSetId.parse('00000000-0000-4000-8000-000000000009');

function finishedWith(sets: { reps: string; weight: string; done: boolean }[]) {
  return Workout.parse({
    id: '00000000-0000-4000-8000-000000000001',
    startedAt: 1000,
    finishedAt: 2000,
    exercises: [
      {
        id: card,
        exerciseId: 'Barbell_Squat',
        sets: sets.map((set, index) => ({
          id: `00000000-0000-4000-8000-00000000001${index}`,
          unit: 'kg',
          ...set,
        })),
      },
    ],
  });
}

it('ticks a set added to a finished workout, leaving the others as they were', () => {
  const edited = applyPastWorkoutEdit(finishedWith([{ reps: '5', weight: '100', done: false }]), {
    kind: 'add-set',
    exerciseId: card,
    setId: added,
    unit: 'lb',
  });

  expect(edited?.exercises[0]?.sets).toEqual([
    expect.objectContaining({ reps: '5', done: false }),
    { id: added, reps: '', weight: '', unit: 'lb', done: true },
  ]);
});

it('ticks the first set of an exercise added to a finished workout', () => {
  const picked = pickPastWorkoutExercise(
    finishedWith([]),
    Exercise.shape.id.parse('Pushups'),
    'kg',
    { exercise: WorkoutExerciseId.parse('00000000-0000-4000-8000-000000000008'), set: added },
  );

  expect(picked).toMatchObject({
    kind: 'added',
    workout: { exercises: [{}, { exerciseId: 'Pushups', sets: [{ id: added, done: true }] }] },
  });
});

it.each([
  ['no reps', { reps: '', weight: '100' }, 'reps'],
  ['a half-typed weight', { reps: '5', weight: '22.' }, 'weight'],
] as const)('finds the first ticked set with %s, by its place on the card', (_, set, problem) => {
  const workout = finishedWith([
    { reps: '', weight: '', done: false },
    { reps: '5', weight: '', done: true },
    { ...set, done: true },
  ]);

  expect(firstIncompleteSet(workout)).toEqual({
    exerciseId: 'Barbell_Squat',
    number: 3,
    problem,
  });
});

it('has nothing to fill in when only unticked sets are blank', () => {
  expect(
    firstIncompleteSet(
      finishedWith([
        { reps: '5', weight: '100', done: true },
        { reps: '', weight: '', done: false },
      ]),
    ),
  ).toBeNull();
});
