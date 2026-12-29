import type { Exercise } from '@compound/contracts';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { uuidv7 } from '../localDatabase/uuidv7.ts';
import { applyPastWorkoutEdit, pickPastWorkoutExercise } from './pastWorkoutEdit.ts';
import { WorkoutExerciseId, WorkoutSetId, type WeightUnit, type Workout } from './workout.ts';
import type { WorkoutEdit } from './workoutEdit.ts';
import { removeWorkoutItem, type WorkoutRemoval } from './workoutRemoval.ts';

type PastWorkoutDraft = {
  /** The finished workout open in the editor, as edited so far. Only saving puts it in the database. */
  draft: Workout | null;
  /** True once the draft differs from what was opened. */
  dirty: boolean;
  /** The card to jump to, after picking an exercise the workout already has. */
  focus: WorkoutExerciseId | null;
  open: (workout: Workout) => void;
  edit: (edit: WorkoutEdit) => void;
  remove: (removal: WorkoutRemoval) => void;
  addExercise: (exerciseId: Exercise['id'], unit: WeightUnit) => void;
  clearFocus: () => void;
  close: () => void;
};

const PastWorkoutDraftContext = createContext<PastWorkoutDraft | null>(null);

export function usePastWorkoutDraft() {
  const value = useContext(PastWorkoutDraftContext);

  if (value === null) {
    throw new Error('PastWorkoutDraftProvider is missing');
  }

  return value;
}

/** Holds the draft above the screens, so the exercise picker can add to it, and apart from useWorkouts, so typing doesn't redraw Train and the calendar underneath. */
export function PastWorkoutDraftProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<Workout | null>(null);
  const [focus, setFocus] = useState<WorkoutExerciseId | null>(null);
  const opened = useRef<Workout | null>(null);
  // Edits read this rather than `draft`, so a fast second edit builds on the first.
  const latest = useRef<Workout | null>(null);

  const show = useCallback((workout: Workout | null) => {
    latest.current = workout;
    setDraft(workout);
  }, []);

  const apply = useCallback(
    (update: (workout: Workout) => Workout | null) => {
      const updated = latest.current === null ? null : update(latest.current);

      if (updated !== null) {
        show(updated);
      }
    },
    [show],
  );

  const open = useCallback(
    (workout: Workout) => {
      opened.current = workout;
      show(workout);
    },
    [show],
  );

  const close = useCallback(() => {
    opened.current = null;
    setFocus(null);
    show(null);
  }, [show]);

  const edit = useCallback(
    (change: WorkoutEdit) => apply((workout) => applyPastWorkoutEdit(workout, change)),
    [apply],
  );

  const remove = useCallback(
    (removal: WorkoutRemoval) => apply((workout) => removeWorkoutItem(workout, removal)),
    [apply],
  );

  const addExercise = useCallback(
    (exerciseId: Exercise['id'], unit: WeightUnit) =>
      apply((workout) => {
        const picked = pickPastWorkoutExercise(workout, exerciseId, unit, {
          exercise: WorkoutExerciseId.parse(uuidv7()),
          set: WorkoutSetId.parse(uuidv7()),
        });

        switch (picked.kind) {
          case 'existing':
            setFocus(picked.focus);

            return null;
          case 'added':
            return picked.workout;
          default: {
            const _exhaustive: never = picked;

            return _exhaustive;
          }
        }
      }),
    [apply],
  );

  const clearFocus = useCallback(() => setFocus(null), []);
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(opened.current);

  const value = useMemo<PastWorkoutDraft>(
    () => ({ draft, dirty, focus, open, edit, remove, addExercise, clearFocus, close }),
    [draft, dirty, focus, open, edit, remove, addExercise, clearFocus, close],
  );

  return <PastWorkoutDraftContext value={value}>{children}</PastWorkoutDraftContext>;
}
