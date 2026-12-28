import { applyRoutineEdit, Routine, RoutineDayId, type RoutineDay } from '../routines/routine.ts';
import { PastWorkout } from './pastWorkouts.ts';
import { nextWorkoutDay, workoutFinishedToday } from './nextDay.ts';

const id = (n: number) => `01930000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const day = (n: number, name: string) => ({ id: id(n), name, exercises: [] });

const split = Routine.parse({
  id: id(1),
  name: 'Push pull legs',
  days: [day(11, 'Push'), day(12, 'Pull'), day(13, 'Legs')],
});

const other = Routine.parse({ id: id(2), name: 'Full body', days: [day(21, 'A'), day(22, 'B')] });

const HOUR = 3_600_000;

let nextId = 100;

/** A finished workout that started at `hour`, from a day named in `routine`, or an empty one. */
function finished(hour: number, routine: Routine | null, dayName = '', hours = 1) {
  nextId += 1;
  const from = routine?.days.find((candidate) => candidate.name === dayName);

  return PastWorkout.parse({
    id: id(nextId),
    startedAt: hour * HOUR,
    finishedAt: (hour + hours) * HOUR,
    exerciseIds: [],
    routineDay:
      routine === null || from === undefined
        ? null
        : {
            routineId: routine.id,
            dayId: from.id,
            routineName: routine.name,
            dayName: from.name,
          },
  });
}

const nextName = (routine: Routine, workouts: PastWorkout[]) =>
  nextWorkoutDay(routine, workouts)?.day.name;

describe('the next day of a routine', () => {
  it('is the first day when none is finished yet', () => {
    expect(nextName(split, [])).toBe('Push');
  });

  it('is the day after the one finished most recently, not the one started most recently', () => {
    expect(nextName(split, [finished(1, split, 'Push')])).toBe('Pull');

    // Pull started before Push and ran on until after it.
    const long = finished(10, split, 'Pull', 5);
    const short = finished(11, split, 'Push', 1);

    expect(nextName(split, [short, long])).toBe('Legs');
    expect(nextName(split, [long, short])).toBe('Legs');
  });

  it('wraps round to the first day after the last', () => {
    expect(nextName(split, [finished(3, split, 'Legs'), finished(1, split, 'Push')])).toBe('Push');
  });

  it("isn't moved by days of another routine or by empty workouts", () => {
    const pushed = finished(1, split, 'Push');

    expect(nextName(split, [finished(5, other, 'A'), pushed])).toBe('Pull');
    expect(nextName(split, [finished(5, null), pushed])).toBe('Pull');
    expect(nextName(split, [finished(5, other, 'B'), finished(4, null)])).toBe('Push');
  });

  it('follows the order the days are in now, with a day added since at the end', () => {
    const pulled = [finished(1, split, 'Pull')];

    const pullLast = applyRoutineEdit(split, {
      kind: 'move-day',
      dayId: RoutineDayId.parse(id(12)),
      to: 2,
    });

    expect(nextName(pullLast, pulled)).toBe('Push');

    const arms: RoutineDay = { id: RoutineDayId.parse(id(14)), name: 'Arms', exercises: [] };
    const withArms = applyRoutineEdit(split, { kind: 'append-day', day: arms });

    expect(nextName(withArms, [finished(1, split, 'Legs')])).toBe('Arms');
  });

  it('goes by the days still in the routine when the last finished one has been removed', () => {
    const withoutPull = applyRoutineEdit(split, {
      kind: 'remove-day',
      dayId: RoutineDayId.parse(id(12)),
    });

    expect(nextName(withoutPull, [finished(2, split, 'Pull'), finished(1, split, 'Push')])).toBe(
      'Legs',
    );
  });

  it('says which place in the order it has', () => {
    expect(nextWorkoutDay(split, [finished(1, split, 'Pull')])?.number).toBe(3);
  });
});

describe('the day finished today', () => {
  const now = new Date(2026, 10, 7, 21);

  /** A day finished at a time on this phone's clock, an hour after it started. */
  const finishedAt = (date: Date, routine: Routine | null, dayName = '') =>
    finished(date.getTime() / HOUR - 1, routine, dayName);

  it('is the one finished most recently, by when it finished', () => {
    const morning = finishedAt(new Date(2026, 10, 7, 8), split, 'Push');
    const evening = finishedAt(new Date(2026, 10, 7, 20), split, 'Pull');

    expect(workoutFinishedToday(split, [morning, evening], now)).toBe('Pull');
    expect(workoutFinishedToday(split, [evening, morning], now)).toBe('Pull');
  });

  it('goes by the day on this phone when it finished, so one that ran past midnight is today', () => {
    const pastMidnight = finishedAt(new Date(2026, 10, 7, 0, 20), split, 'Push');
    const justBefore = finishedAt(new Date(2026, 10, 6, 23, 59), split, 'Push');

    expect(workoutFinishedToday(split, [pastMidnight], now)).toBe('Push');
    expect(workoutFinishedToday(split, [justBefore], now)).toBeNull();
  });

  it("is none for another routine's day or an empty workout", () => {
    const today = new Date(2026, 10, 7, 20);

    expect(workoutFinishedToday(split, [], now)).toBeNull();
    expect(
      workoutFinishedToday(split, [finishedAt(today, other, 'A'), finishedAt(today, null)], now),
    ).toBeNull();
  });

  it('still counts a day taken out of the routine since', () => {
    const withoutPull = applyRoutineEdit(split, {
      kind: 'remove-day',
      dayId: RoutineDayId.parse(id(12)),
    });

    expect(
      workoutFinishedToday(
        withoutPull,
        [finishedAt(new Date(2026, 10, 7, 20), split, 'Pull')],
        now,
      ),
    ).toBe('Pull');
  });
});
