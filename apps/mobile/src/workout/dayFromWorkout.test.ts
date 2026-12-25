import { MAX_EXERCISES, RoutineDay, RoutineDayId } from '../routines/routine.ts';
import { dayFromWorkout } from './dayFromWorkout.ts';
import { Workout } from './workout.ts';

const id = (n: number) => `01930000-0000-7000-8000-${String(n).padStart(12, '0')}`;

function counter(from: number) {
  let n = from;

  return () => id(n++);
}

type Logged = { exerciseId: string; done?: string[]; left?: string[] };

/** The day saved from a workout with these reps ticked (`done`) and not ticked (`left`) for each exercise. */
function dayOf(logged: Logged[]) {
  const nextId = counter(1);

  const sets = (reps: string[], done: boolean) =>
    reps.map((typed) => ({ id: nextId(), reps: typed, weight: '60', unit: 'kg', done }));

  const workout = Workout.parse({
    id: nextId(),
    startedAt: 1000,
    finishedAt: 2000,
    exercises: logged.map(({ exerciseId, done = [], left = [] }) => ({
      id: nextId(),
      exerciseId,
      sets: [...sets(done, true), ...sets(left, false)],
    })),
  });

  return dayFromWorkout({
    id: RoutineDayId.parse(id(9000)),
    name: 'Legs',
    workout,
    newId: counter(5000),
  });
}

const targets = (logged: Logged) =>
  dayOf([logged]).exercises.map(({ sets, reps }) => ({ sets, reps }));

it("keeps the workout's exercises in order, each under a new id, with the sets and reps done", () => {
  const day = dayOf([
    { exerciseId: 'Barbell_Squat', done: ['5', '5', '5'] },
    { exerciseId: 'Pushups', done: ['20'] },
  ]);

  expect(day).toEqual({
    id: id(9000),
    name: 'Legs',
    exercises: [
      { id: id(5000), exerciseId: 'Barbell_Squat', sets: 3, reps: 5 },
      { id: id(5001), exerciseId: 'Pushups', sets: 1, reps: 20 },
    ],
  });
});

it('targets the reps done most often, and the higher of a tie', () => {
  expect(targets({ exerciseId: 'Pullups', done: ['12', '8', '8'] })).toEqual([
    { sets: 3, reps: 8 },
  ]);
  expect(targets({ exerciseId: 'Pullups', done: ['8', '9', '10'] })).toEqual([
    { sets: 3, reps: 10 },
  ]);
});

it('counts only the ticked sets once any set is ticked', () => {
  expect(targets({ exerciseId: 'Pullups', done: ['8', '8'], left: ['12', ''] })).toEqual([
    { sets: 2, reps: 8 },
  ]);
});

it('keeps an exercise with nothing ticked, at the reps typed for it, or at 3 sets of 10 with none typed', () => {
  expect(targets({ exerciseId: 'Pullups', left: ['6', '6', ''] })).toEqual([{ sets: 2, reps: 6 }]);
  expect(targets({ exerciseId: 'Pullups', left: ['', '0'] })).toEqual([{ sets: 3, reps: 10 }]);
});

it("fits a workout past a day's limits: 10 sets an exercise and 50 exercises", () => {
  const day = dayOf(
    Array.from({ length: MAX_EXERCISES + 1 }, () => ({
      exerciseId: 'Pullups',
      done: Array.from({ length: 11 }, () => '5'),
    })),
  );

  expect(day.exercises).toHaveLength(50);
  expect(day.exercises[0]?.sets).toBe(10);
  expect(RoutineDay.safeParse(day).success).toBe(true);
});
