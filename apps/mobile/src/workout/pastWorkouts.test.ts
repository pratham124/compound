import {
  dayOf,
  firstWorkoutMonth,
  monthOf,
  monthTitle,
  monthWeeks,
  PastWorkout,
  stepMonth,
  workoutsByDay,
  workoutsByMonth,
  workoutsInWeek,
} from './pastWorkouts.ts';

let nextId = 0;

function workoutAt(startedAt: Date, minutes = 45) {
  nextId += 1;

  return PastWorkout.parse({
    id: `00000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`,
    startedAt: startedAt.getTime(),
    finishedAt: startedAt.getTime() + minutes * 60_000,
    exerciseIds: ['Pushups'],
  });
}

it('puts a workout on the local day it started, even when it finished after midnight', () => {
  const late = workoutAt(new Date(2026, 10, 6, 23, 40));

  expect([...workoutsByDay([late])]).toEqual([['2026-11-06', [late]]]);
});

it('keeps both workouts of a day, in the order given', () => {
  const evening = workoutAt(new Date(2026, 10, 6, 18));
  const morning = workoutAt(new Date(2026, 10, 6, 7));

  expect(workoutsByDay([evening, morning]).get(dayOf(new Date(2026, 10, 6)))).toEqual([
    evening,
    morning,
  ]);
});

it('keeps a month apart from its neighbours and from the same month of another year', () => {
  const first = workoutAt(new Date(2026, 10, 1, 0, 0));
  const last = workoutAt(new Date(2026, 10, 30, 23, 59));
  const before = workoutAt(new Date(2026, 9, 31, 23, 59));
  const yearBefore = workoutAt(new Date(2025, 10, 15, 12));

  const byMonth = workoutsByMonth([last, first, before, yearBefore]);

  expect(byMonth.get(monthOf(new Date(2026, 10, 7)))).toEqual([last, first]);
});

it('steps across a year end in both directions', () => {
  const january = monthOf(new Date(2027, 0, 31));

  expect(monthTitle(january)).toBe('January 2027');
  expect(monthTitle(stepMonth(january, -1))).toBe('December 2026');
  expect(monthTitle(stepMonth(stepMonth(january, -1), 1))).toBe('January 2027');
});

it('fills six weeks from Monday with the days of the months either side', () => {
  // 1 December 2026 is a Tuesday.
  const december = monthWeeks(monthOf(new Date(2026, 11, 25)));

  expect(december.map((week) => week.map((day) => day.date))).toEqual([
    [30, 1, 2, 3, 4, 5, 6],
    [7, 8, 9, 10, 11, 12, 13],
    [14, 15, 16, 17, 18, 19, 20],
    [21, 22, 23, 24, 25, 26, 27],
    [28, 29, 30, 31, 1, 2, 3],
    [4, 5, 6, 7, 8, 9, 10],
  ]);
  expect(december.flat().filter((day) => day.inMonth)).toHaveLength(31);
  expect(december[0]?.[0]).toEqual({ key: '2026-11-30', date: 30, inMonth: false });
  expect(december[5]?.[6]).toEqual({ key: '2027-01-10', date: 10, inMonth: false });
  // February 2027 starts on a Monday and has exactly four weeks of its own.
  expect(monthWeeks(monthOf(new Date(2027, 1, 1)))).toHaveLength(6);
});

it('keeps the week from Monday midnight up to the next Monday midnight, across a year end', () => {
  const before = workoutAt(new Date(2026, 11, 27, 23, 59));
  const first = workoutAt(new Date(2026, 11, 28, 0, 0));
  const last = workoutAt(new Date(2027, 0, 3, 23, 59));
  const after = workoutAt(new Date(2027, 0, 4, 0, 0));

  expect(workoutsInWeek([after, last, first, before], dayOf(new Date(2026, 11, 31, 12)))).toEqual([
    last,
    first,
  ]);
});

it('finds the month of the earliest workout, or none with no workouts', () => {
  const newest = workoutAt(new Date(2026, 10, 6));
  const oldest = workoutAt(new Date(2026, 7, 20));

  expect(firstWorkoutMonth([newest, oldest])).toBe(monthOf(new Date(2026, 7, 1)));
  expect(firstWorkoutMonth([])).toBeNull();
});
