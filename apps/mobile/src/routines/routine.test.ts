import { Exercise } from '@compound/contracts';

import {
  applyRoutineEdit,
  currentRoutine,
  emptyRoutine,
  madeCurrent,
  MAX_DAYS,
  MAX_EXERCISES,
  NAME_MAX,
  routinesEqual,
  routineToSave,
  RoutineDayId,
  RoutineExerciseId,
  RoutineId,
  type Routine,
} from './routine.ts';

const routineId = RoutineId.parse('00000000-0000-7000-8000-000000000001');
const secondRoutineId = RoutineId.parse('00000000-0000-7000-8000-000000000009');
const firstDay = RoutineDayId.parse('00000000-0000-7000-8000-000000000002');
const secondDay = RoutineDayId.parse('00000000-0000-7000-8000-000000000003');
const benchRow = RoutineExerciseId.parse('00000000-0000-7000-8000-000000000004');
const squatRow = RoutineExerciseId.parse('00000000-0000-7000-8000-000000000005');
const bench = Exercise.shape.id.parse('Barbell_Bench_Press_-_Medium_Grip');
const squat = Exercise.shape.id.parse('Barbell_Squat');

function apply(routine: Routine, ...edits: Parameters<typeof applyRoutineEdit>[1][]) {
  return edits.reduce((current, edit) => applyRoutineEdit(current, edit), routine);
}

describe('which routine is current', () => {
  const oldest = { ...emptyRoutine({ id: routineId, firstDay }), name: 'Oldest' };
  const newer = { ...oldest, id: secondRoutineId, name: 'Newer' };

  it('is the first one made until another is made current, whatever order they are listed in', () => {
    expect(currentRoutine([])).toBeNull();
    expect(currentRoutine([oldest, newer])?.name).toBe('Oldest');
    expect(currentRoutine([newer, oldest])?.name).toBe('Oldest');
  });

  it('is the one made current last, and an earlier one can be made current again', () => {
    const switched = { ...newer, currentSince: 1000 };

    expect(currentRoutine([oldest, switched])?.name).toBe('Newer');
    expect(currentRoutine([madeCurrent(oldest, [oldest, switched], 2000), switched])?.name).toBe(
      'Oldest',
    );
  });

  it("follows the routine just picked even when another phone's clock was ahead", () => {
    const fromFastClock = { ...newer, currentSince: 9000 };
    const all = [oldest, fromFastClock];

    expect(currentRoutine([madeCurrent(oldest, all, 2000), fromFastClock])?.name).toBe('Oldest');
  });
});

describe('building a routine by hand', () => {
  it('starts unnamed with one day, Day 1, ready for exercises', () => {
    expect(emptyRoutine({ id: routineId, firstDay })).toEqual({
      id: routineId,
      name: '',
      currentSince: null,
      days: [{ id: firstDay, name: 'Day 1', exercises: [] }],
    });
  });

  it('adds a new day at the end, numbered after the days already there', () => {
    const routine = apply(emptyRoutine({ id: routineId, firstDay }), {
      kind: 'add-day',
      dayId: secondDay,
    });

    expect(routine.days.map((day) => day.name)).toEqual(['Day 1', 'Day 2']);
    expect(routine.days.at(-1)?.id).toBe(secondDay);
  });

  it('adds an exercise to one day with a target of 3 sets of 10 reps', () => {
    const routine = apply(
      emptyRoutine({ id: routineId, firstDay }),
      { kind: 'add-day', dayId: secondDay },
      { kind: 'add-exercise', dayId: secondDay, rowId: squatRow, exerciseId: squat },
    );

    expect(routine.days[0]?.exercises).toEqual([]);
    expect(routine.days[1]?.exercises).toEqual([
      { id: squatRow, exerciseId: squat, sets: 3, reps: 10 },
    ]);
  });

  it("doesn't add an exercise a second time to the same day", () => {
    const once = apply(emptyRoutine({ id: routineId, firstDay }), {
      kind: 'add-exercise',
      dayId: firstDay,
      rowId: benchRow,
      exerciseId: bench,
    });

    expect(
      apply(once, { kind: 'add-exercise', dayId: firstDay, rowId: squatRow, exerciseId: bench }),
    ).toBe(once);
  });

  it('sets targets within 1 to 10 sets and 1 to 999 reps', () => {
    const routine = apply(emptyRoutine({ id: routineId, firstDay }), {
      kind: 'add-exercise',
      dayId: firstDay,
      rowId: benchRow,
      exerciseId: bench,
    });

    expect(
      apply(routine, { kind: 'target', rowId: benchRow, sets: 5, reps: 5 }).days[0]?.exercises[0],
    ).toMatchObject({ sets: 5, reps: 5 });
    expect(
      apply(routine, { kind: 'target', rowId: benchRow, sets: 11, reps: 0 }).days[0]?.exercises[0],
    ).toMatchObject({ sets: 10, reps: 1 });
    expect(
      apply(routine, { kind: 'target', rowId: benchRow, sets: 10, reps: 999 }).days[0]
        ?.exercises[0],
    ).toMatchObject({ sets: 10, reps: 999 });
    expect(
      apply(routine, { kind: 'target', rowId: benchRow, sets: 3, reps: 1000 }).days[0]
        ?.exercises[0],
    ).toMatchObject({ sets: 3, reps: 999 });
  });

  it('removes one exercise and keeps the rest of the day', () => {
    const routine = apply(
      emptyRoutine({ id: routineId, firstDay }),
      { kind: 'add-exercise', dayId: firstDay, rowId: benchRow, exerciseId: bench },
      { kind: 'add-exercise', dayId: firstDay, rowId: squatRow, exerciseId: squat },
      { kind: 'remove-exercise', rowId: benchRow },
    );

    expect(routine.days[0]?.exercises.map((exercise) => exercise.exerciseId)).toEqual([squat]);
  });

  it('refuses adding a day past the limit or an exercise past the per-day limit', () => {
    let fullDays = emptyRoutine({ id: routineId, firstDay });

    for (let index = 1; index < MAX_DAYS; index += 1) {
      fullDays = applyRoutineEdit(fullDays, {
        kind: 'add-day',
        dayId: RoutineDayId.parse(
          `00000000-0000-7000-8000-${String(index + 10).padStart(12, '0')}`,
        ),
      });
    }

    expect(fullDays.days).toHaveLength(MAX_DAYS);
    expect(applyRoutineEdit(fullDays, { kind: 'add-day', dayId: secondDay })).toBe(fullDays);

    let fullDay = emptyRoutine({ id: routineId, firstDay });

    for (let index = 0; index < MAX_EXERCISES; index += 1) {
      fullDay = applyRoutineEdit(fullDay, {
        kind: 'add-exercise',
        dayId: firstDay,
        rowId: RoutineExerciseId.parse(
          `00000000-0000-7000-8000-${String(index + 100).padStart(12, '0')}`,
        ),
        exerciseId: Exercise.shape.id.parse(`Exercise_${index}`),
      });
    }

    expect(fullDay.days[0]?.exercises).toHaveLength(MAX_EXERCISES);
    expect(
      applyRoutineEdit(fullDay, {
        kind: 'add-exercise',
        dayId: firstDay,
        rowId: benchRow,
        exerciseId: bench,
      }),
    ).toBe(fullDay);
  });

  it('truncates routine and day names at the maximum length', () => {
    const tooLong = 'a'.repeat(NAME_MAX + 15);

    const routine = apply(
      emptyRoutine({ id: routineId, firstDay }),
      { kind: 'name', name: tooLong },
      { kind: 'day-name', dayId: firstDay, name: tooLong },
    );

    expect(routine.name).toHaveLength(NAME_MAX);
    expect(routine.days[0]?.name).toHaveLength(NAME_MAX);
  });

  it('removes a day when more than one exists, and refuses to remove the only remaining day', () => {
    const oneDay = emptyRoutine({ id: routineId, firstDay });

    expect(applyRoutineEdit(oneDay, { kind: 'remove-day', dayId: firstDay })).toBe(oneDay);

    const twoDays = apply(oneDay, { kind: 'add-day', dayId: secondDay });
    const afterRemove = applyRoutineEdit(twoDays, { kind: 'remove-day', dayId: secondDay });

    expect(afterRemove.days.map((day) => day.id)).toEqual([firstDay]);
    expect(applyRoutineEdit(afterRemove, { kind: 'remove-day', dayId: firstDay })).toBe(
      afterRemove,
    );
  });

  it('detects whether a draft differs from how it opened', () => {
    const base = apply(emptyRoutine({ id: routineId, firstDay }), {
      kind: 'add-exercise',
      dayId: firstDay,
      rowId: benchRow,
      exerciseId: bench,
    });

    expect(
      routinesEqual(base, {
        ...base,
        days: base.days.map((day) => ({
          ...day,
          exercises: day.exercises.map((exercise) => ({ ...exercise })),
        })),
      }),
    ).toBe(true);
    expect(routinesEqual(base, applyRoutineEdit(base, { kind: 'name', name: 'Push' }))).toBe(false);
    expect(
      routinesEqual(
        base,
        applyRoutineEdit(base, { kind: 'target', rowId: benchRow, sets: 4, reps: 10 }),
      ),
    ).toBe(false);
    expect(
      routinesEqual(
        base,
        applyRoutineEdit(base, { kind: 'target', rowId: benchRow, sets: 3, reps: 12 }),
      ),
    ).toBe(false);
    expect(routinesEqual(base, applyRoutineEdit(base, { kind: 'add-day', dayId: secondDay }))).toBe(
      false,
    );
  });
});

describe('rearranging a routine', () => {
  const thirdDay = RoutineDayId.parse('00000000-0000-7000-8000-000000000006');
  const rowRow = RoutineExerciseId.parse('00000000-0000-7000-8000-000000000007');
  const row = Exercise.shape.id.parse('Bent_Over_Barbell_Row');

  const threeDays = () =>
    apply(
      emptyRoutine({ id: routineId, firstDay }),
      { kind: 'add-day', dayId: secondDay },
      { kind: 'add-day', dayId: thirdDay },
    );

  const oneDay = () =>
    apply(
      emptyRoutine({ id: routineId, firstDay }),
      { kind: 'add-exercise', dayId: firstDay, rowId: benchRow, exerciseId: bench },
      { kind: 'add-exercise', dayId: firstDay, rowId: squatRow, exerciseId: squat },
      { kind: 'add-exercise', dayId: firstDay, rowId: rowRow, exerciseId: row },
    );

  const order = (routine: Routine) =>
    routine.days[0]?.exercises.map((exercise) => exercise.exerciseId);

  it('moves a day to any place, the others closing up, and ignores a place outside the routine', () => {
    expect(
      apply(threeDays(), { kind: 'move-day', dayId: firstDay, to: 2 }).days.map((day) => day.id),
    ).toEqual([secondDay, thirdDay, firstDay]);
    expect(
      apply(threeDays(), { kind: 'move-day', dayId: thirdDay, to: 0 }).days.map((day) => day.id),
    ).toEqual([thirdDay, firstDay, secondDay]);

    const days = threeDays();

    expect(applyRoutineEdit(days, { kind: 'move-day', dayId: secondDay, to: 1 })).toBe(days);
    expect(applyRoutineEdit(days, { kind: 'move-day', dayId: firstDay, to: -1 })).toBe(days);
    expect(applyRoutineEdit(days, { kind: 'move-day', dayId: thirdDay, to: 3 })).toBe(days);
  });

  it('moves an exercise to any place within its day, the others closing up', () => {
    expect(order(apply(oneDay(), { kind: 'move-exercise', rowId: benchRow, to: 2 }))).toEqual([
      squat,
      row,
      bench,
    ]);
    expect(order(apply(oneDay(), { kind: 'move-exercise', rowId: rowRow, to: 0 }))).toEqual([
      row,
      bench,
      squat,
    ]);
    expect(order(apply(oneDay(), { kind: 'move-exercise', rowId: squatRow, to: 0 }))).toEqual([
      squat,
      bench,
      row,
    ]);

    const routine = oneDay();

    expect(applyRoutineEdit(routine, { kind: 'move-exercise', rowId: rowRow, to: 3 })).toBe(
      routine,
    );
  });

  it('swaps the exercise in a row and keeps its place, id and targets', () => {
    const deadlift = Exercise.shape.id.parse('Barbell_Deadlift');

    const routine = apply(
      oneDay(),
      { kind: 'target', rowId: squatRow, sets: 5, reps: 5 },
      { kind: 'swap-exercise', rowId: squatRow, exerciseId: deadlift },
    );

    expect(routine.days[0]?.exercises[1]).toEqual({
      id: squatRow,
      exerciseId: deadlift,
      sets: 5,
      reps: 5,
    });
    expect(order(routine)).toEqual([bench, deadlift, row]);
  });

  it("won't swap to an exercise already in that day", () => {
    const routine = oneDay();

    expect(
      applyRoutineEdit(routine, { kind: 'swap-exercise', rowId: squatRow, exerciseId: bench }),
    ).toBe(routine);
  });
});

describe('saving a routine', () => {
  it("can't be saved without a name", () => {
    expect(
      routineToSave(
        apply(emptyRoutine({ id: routineId, firstDay }), { kind: 'name', name: '   ' }),
      ),
    ).toBeNull();
  });

  it('trims the names, and a day left blank keeps its number', () => {
    const routine = apply(
      emptyRoutine({ id: routineId, firstDay }),
      { kind: 'name', name: '  Push pull legs ' },
      { kind: 'add-day', dayId: secondDay },
      { kind: 'day-name', dayId: firstDay, name: ' Push ' },
      { kind: 'day-name', dayId: secondDay, name: ' ' },
    );

    expect(routineToSave(routine)).toMatchObject({
      name: 'Push pull legs',
      days: [{ name: 'Push' }, { name: 'Day 2' }],
    });
  });
});
