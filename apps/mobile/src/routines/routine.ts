import {
  Exercise,
  MAX_DAYS_PER_ROUTINE,
  MAX_EXERCISES_PER_DAY,
  ROUTINE_NAME_MAX,
  TARGET_REPS,
  TARGET_SETS,
  UuidV7,
} from '@compound/contracts';
import { z } from 'zod';

export { TARGET_REPS, TARGET_SETS };

// The phone's own schema rather than the wire body's: a draft may have blank names until it is saved, and its ids are
// branded so a day's id can't be passed where an exercise row's is expected. The limits are the server's.

export const RoutineId = UuidV7.brand<'RoutineId'>();

export type RoutineId = z.infer<typeof RoutineId>;

export const RoutineDayId = UuidV7.brand<'RoutineDayId'>();

export type RoutineDayId = z.infer<typeof RoutineDayId>;

export const RoutineExerciseId = UuidV7.brand<'RoutineExerciseId'>();

export type RoutineExerciseId = z.infer<typeof RoutineExerciseId>;

export const DEFAULT_TARGET = { sets: 3, reps: 10 } as const;

export const NAME_MAX = ROUTINE_NAME_MAX;

export const MAX_DAYS = MAX_DAYS_PER_ROUTINE;

export const MAX_EXERCISES = MAX_EXERCISES_PER_DAY;

export const RoutineExercise = z.object({
  id: RoutineExerciseId,
  exerciseId: Exercise.shape.id,
  sets: z.number().int().min(TARGET_SETS.min).max(TARGET_SETS.max),
  reps: z.number().int().min(TARGET_REPS.min).max(TARGET_REPS.max),
});

export type RoutineExercise = z.infer<typeof RoutineExercise>;

export const RoutineDay = z.object({
  id: RoutineDayId,
  name: z.string().max(NAME_MAX),
  exercises: z.array(RoutineExercise).max(MAX_EXERCISES),
});

export type RoutineDay = z.infer<typeof RoutineDay>;

export const Routine = z.object({
  id: RoutineId,
  name: z.string().max(NAME_MAX),
  /** When it was last made current; null when it never was, including routines saved before one could be. */
  currentSince: z.number().int().nonnegative().nullable().default(null),
  days: z.array(RoutineDay).max(MAX_DAYS),
});

export type Routine = z.infer<typeof Routine>;

/** The routine Train follows: the one made current last. Until one has been, it's the oldest, so the first routine made is current without asking. The screens call it the active routine; the code doesn't, because an active workout is one in progress. */
export function currentRoutine(routines: readonly Routine[]): Routine | null {
  const [current] = [...routines].sort(
    (a, b) =>
      (b.currentSince ?? -1) - (a.currentSince ?? -1) ||
      // Ids are UUIDv7, so the lower one was made first.
      a.id.localeCompare(b.id),
  );

  return current ?? null;
}

/** The routine made current at `now`, or just after the latest one when another phone's clock was ahead. */
export function madeCurrent(routine: Routine, all: readonly Routine[], now: number): Routine {
  const latest = Math.max(-1, ...all.map(({ currentSince }) => currentSince ?? -1));

  return { ...routine, currentSince: Math.max(now, latest + 1) };
}

export type RoutineEdit =
  | { kind: 'name'; name: string }
  | { kind: 'add-day'; dayId: RoutineDayId }
  | { kind: 'append-day'; day: RoutineDay }
  | { kind: 'remove-day'; dayId: RoutineDayId }
  | { kind: 'day-name'; dayId: RoutineDayId; name: string }
  | {
      kind: 'add-exercise';
      dayId: RoutineDayId;
      rowId: RoutineExerciseId;
      exerciseId: Exercise['id'];
    }
  | { kind: 'target'; rowId: RoutineExerciseId; sets: number; reps: number }
  | { kind: 'remove-exercise'; rowId: RoutineExerciseId }
  | { kind: 'move-day'; dayId: RoutineDayId; to: number }
  | { kind: 'move-exercise'; rowId: RoutineExerciseId; to: number }
  | { kind: 'swap-exercise'; rowId: RoutineExerciseId; exerciseId: Exercise['id'] };

export const dayNumberName = (index: number) => `Day ${index + 1}`;

export function emptyRoutine({ id, firstDay }: { id: RoutineId; firstDay: RoutineDayId }): Routine {
  return {
    id,
    name: '',
    currentSince: null,
    days: [{ id: firstDay, name: dayNumberName(0), exercises: [] }],
  };
}

const clamp = (value: number, { min, max }: { min: number; max: number }) =>
  Math.min(max, Math.max(min, Math.round(value)));

/** Applies one edit; returns the same routine when the edit changes nothing, such as an exercise already in that day. */
export function applyRoutineEdit(routine: Routine, edit: RoutineEdit): Routine {
  switch (edit.kind) {
    case 'name':
      return { ...routine, name: edit.name.slice(0, NAME_MAX) };
    case 'add-day':
      return appendDay(routine, {
        id: edit.dayId,
        name: dayNumberName(routine.days.length),
        exercises: [],
      });
    case 'append-day':
      return appendDay(routine, edit.day);
    case 'remove-day':
      return removeDay(routine, edit.dayId);
    case 'day-name':
      return updateDay(routine, edit.dayId, (day) => ({
        ...day,
        name: edit.name.slice(0, NAME_MAX),
      }));
    case 'add-exercise':
      return addExercise(routine, edit.dayId, edit.rowId, edit.exerciseId);
    case 'target':
      return setExerciseTarget(routine, edit.rowId, edit.sets, edit.reps);
    case 'remove-exercise':
      return removeExercise(routine, edit.rowId);
    case 'move-day':
      return moveDay(routine, edit.dayId, edit.to);
    case 'move-exercise':
      return moveExercise(routine, edit.rowId, edit.to);
    case 'swap-exercise':
      return swapExercise(routine, edit.rowId, edit.exerciseId);
    default: {
      const _exhaustive: never = edit;

      return _exhaustive;
    }
  }
}

function hasExercise(day: RoutineDay, exerciseId: Exercise['id']): boolean {
  return day.exercises.some((exercise) => exercise.exerciseId === exerciseId);
}

function appendDay(routine: Routine, day: RoutineDay): Routine {
  if (routine.days.length >= MAX_DAYS) {
    return routine;
  }

  return { ...routine, days: [...routine.days, day] };
}

function removeDay(routine: Routine, dayId: RoutineDayId): Routine {
  if (routine.days.length <= 1) {
    return routine;
  }

  const days = routine.days.filter((day) => day.id !== dayId);

  if (days.length === routine.days.length) {
    return routine;
  }

  return { ...routine, days };
}

function addExercise(
  routine: Routine,
  dayId: RoutineDayId,
  rowId: RoutineExerciseId,
  exerciseId: Exercise['id'],
): Routine {
  return updateDay(routine, dayId, (day) => {
    if (day.exercises.length >= MAX_EXERCISES || hasExercise(day, exerciseId)) {
      return day;
    }

    const added: RoutineExercise = { id: rowId, exerciseId, ...DEFAULT_TARGET };

    return { ...day, exercises: [...day.exercises, added] };
  });
}

function setExerciseTarget(
  routine: Routine,
  rowId: RoutineExerciseId,
  sets: number,
  reps: number,
): Routine {
  const nextSets = clamp(sets, TARGET_SETS);
  const nextReps = clamp(reps, TARGET_REPS);

  return updateDayOfRow(routine, rowId, (day) => {
    const current = day.exercises.find((exercise) => exercise.id === rowId);

    if (current === undefined || (current.sets === nextSets && current.reps === nextReps)) {
      return day;
    }

    const exercises = day.exercises.map((exercise) =>
      exercise.id === rowId ? { ...exercise, sets: nextSets, reps: nextReps } : exercise,
    );

    return { ...day, exercises };
  });
}

function removeExercise(routine: Routine, rowId: RoutineExerciseId): Routine {
  return updateDayOfRow(routine, rowId, (day) => {
    const exercises = day.exercises.filter((exercise) => exercise.id !== rowId);

    if (exercises.length === day.exercises.length) {
      return day;
    }

    return { ...day, exercises };
  });
}

function moveDay(routine: Routine, dayId: RoutineDayId, to: number): Routine {
  const from = routine.days.findIndex((day) => day.id === dayId);
  const days = moved(routine.days, from, to);

  if (days === routine.days) {
    return routine;
  }

  return { ...routine, days };
}

function moveExercise(routine: Routine, rowId: RoutineExerciseId, to: number): Routine {
  return updateDayOfRow(routine, rowId, (day) => {
    const from = day.exercises.findIndex((exercise) => exercise.id === rowId);
    const exercises = moved(day.exercises, from, to);

    if (exercises === day.exercises) {
      return day;
    }

    return { ...day, exercises };
  });
}

function swapExercise(
  routine: Routine,
  rowId: RoutineExerciseId,
  exerciseId: Exercise['id'],
): Routine {
  return updateDayOfRow(routine, rowId, (day) => {
    if (hasExercise(day, exerciseId)) {
      return day;
    }

    const exercises = day.exercises.map((exercise) =>
      exercise.id === rowId ? { ...exercise, exerciseId } : exercise,
    );

    return { ...day, exercises };
  });
}

function updateDay(
  routine: Routine,
  dayId: RoutineDayId,
  update: (day: RoutineDay) => RoutineDay,
): Routine {
  let changed = false;

  const days = routine.days.map((day) => {
    if (day.id !== dayId) {
      return day;
    }

    const updated = update(day);

    changed = updated !== day;

    return updated;
  });

  if (!changed) {
    return routine;
  }

  return { ...routine, days };
}

function updateDayOfRow(
  routine: Routine,
  rowId: RoutineExerciseId,
  update: (day: RoutineDay) => RoutineDay,
): Routine {
  const day = routine.days.find((candidate) =>
    candidate.exercises.some((exercise) => exercise.id === rowId),
  );

  if (day === undefined) {
    return routine;
  }

  return updateDay(routine, day.id, update);
}

/** The list with the item at `from` moved to `to`, the others closing up; the same list when either is out of range or they match. */
function moved<T>(items: T[], from: number, to: number): T[] {
  const item = items[from];

  if (item === undefined || from === to || to < 0 || to >= items.length) {
    return items;
  }

  const next = items.filter((_, index) => index !== from);

  next.splice(to, 0, item);

  return next;
}

/** The routine as it is stored, with names trimmed and a blank day named by its number; null while it has no name. */
export function routineToSave(routine: Routine): Routine | null {
  const name = routine.name.trim();

  if (name === '') {
    return null;
  }

  return {
    ...routine,
    name,
    days: routine.days.map((day, index) => ({
      ...day,
      name: day.name.trim() === '' ? dayNumberName(index) : day.name.trim(),
    })),
  };
}

/** Whether two routines have identical names, days, exercises and targets. */
export function routinesEqual(first: Routine, second: Routine): boolean {
  if (
    first.id !== second.id ||
    first.name !== second.name ||
    first.days.length !== second.days.length
  ) {
    return false;
  }

  return first.days.every((day, dayIndex) => {
    const otherDay = second.days[dayIndex];

    if (
      otherDay === undefined ||
      day.id !== otherDay.id ||
      day.name !== otherDay.name ||
      day.exercises.length !== otherDay.exercises.length
    ) {
      return false;
    }

    return day.exercises.every((exercise, exerciseIndex) => {
      const otherExercise = otherDay.exercises[exerciseIndex];

      return (
        otherExercise !== undefined &&
        exercise.id === otherExercise.id &&
        exercise.exerciseId === otherExercise.exerciseId &&
        exercise.sets === otherExercise.sets &&
        exercise.reps === otherExercise.reps
      );
    });
  });
}
