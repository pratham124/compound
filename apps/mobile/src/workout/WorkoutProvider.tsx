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

import { useAuthClient } from '../auth/AuthClientContext.tsx';
import { useSignedInSession } from '../auth/useSignedInSession.ts';
import { fetchProfile } from '../profile/profileApi.ts';
import { refreshWorkoutUnits } from '../profile/refreshWorkoutUnits.ts';
import { useSyncKick } from '../sync/OutboxSync.tsx';
import { uuidv7 } from '../localDatabase/uuidv7.ts';
import type { RoutineDay } from '../routines/routine.ts';
import type { LastTimes } from './lastTime.ts';
import type { PastWorkoutsState } from './pastWorkouts.ts';
import type { PersonalRecords } from './personalRecords.ts';
import { workoutFromDay } from './workoutFromDay.ts';
import { pickExercise } from './pickExercise.ts';
import { useLastTimes } from './useLastTimes.ts';
import { useLatest } from './useLatest.ts';
import { usePastWorkouts } from './usePastWorkouts.ts';
import { useRecords } from './useRecords.ts';
import { useSaveQueue } from './useSaveQueue.ts';
import { useWorkoutStore, type RefreshUnits, type WorkoutState } from './useWorkoutStore.ts';
import { WorkoutExerciseId, WorkoutId, WorkoutSetId, type Workout } from './workout.ts';
import { applyWorkoutEdit, type WorkoutEdit } from './workoutEdit.ts';
import { removeWorkoutItem, type WorkoutRemoval } from './workoutRemoval.ts';
import { WorkoutStatusContext, type WorkoutStatus } from './workoutStatus.ts';
import type { WorkoutStore } from './workoutStore.ts';

type WorkoutActions = {
  state: WorkoutState;
  lastTimes: LastTimes;
  records: PersonalRecords;
  past: PastWorkoutsState;
  saving: boolean;
  error: boolean;
  focus: WorkoutExerciseId | null;
  clearFocus: () => void;
  reload: () => void;
  /** Starts an empty workout, or one filled in from a routine's day; false when the database refused it or a workout is already open. */
  start: (day?: RoutineDay) => Promise<boolean>;
  edit: (edit: WorkoutEdit) => void;
  remove: (removal: WorkoutRemoval) => void;
  addExercise: (exerciseId: Exercise['id']) => void;
  retry: () => void;
  finish: () => Promise<WorkoutId | null>;
  findWorkout: (id: WorkoutId) => Promise<Workout | null>;
};

const WorkoutContext = createContext<WorkoutActions | null>(null);

export function useWorkouts() {
  const value = useContext(WorkoutContext);

  if (value === null) {
    throw new Error('WorkoutProvider is missing');
  }

  return value;
}

export function WorkoutProvider({ children }: { children: ReactNode }) {
  const authClient = useAuthClient();
  const { session } = useSignedInSession();

  const refreshUnits = useCallback<RefreshUnits>(
    (store, isCurrent) =>
      refreshWorkoutUnits(
        store,
        async () => {
          if (!isCurrent()) {
            return null;
          }

          const cookie = await authClient.getCookie();

          if (!isCurrent()) {
            return null;
          }

          return fetchProfile({
            baseUrl: process.env.EXPO_PUBLIC_API_URL,
            cookie,
            fetch: globalThis.fetch,
            timeoutMs: 5000,
            timeZone: undefined,
          });
        },
        isCurrent,
      ),
    [authClient],
  );

  // Deliberately no expiry check: an expired session still opens this account's local workouts offline; the sync ticket enforces the session.
  return (
    <AccountWorkouts
      key={session?.user.id ?? 'signed-out'}
      userId={session?.user.id ?? null}
      refreshUnits={refreshUnits}
    >
      {children}
    </AccountWorkouts>
  );
}

type AccountWorkoutsProps = {
  children: ReactNode;
  userId: string | null;
  refreshUnits?: RefreshUnits;
};

export function AccountWorkouts({ children, userId, refreshUnits }: AccountWorkoutsProps) {
  const kickSync = useSyncKick();
  const [attempt, setAttempt] = useState(0);
  const [focus, setFocus] = useState<WorkoutExerciseId | null>(null);
  // The workout lives in three places: latestWorkout (newest; actions read it so a fast second edit builds on the first),
  // state.active (what is rendered) and the database (what survives a restart). The save queue's version counters track the gap between memory and the database.
  const store = useRef<WorkoutStore | null>(null);
  const latestWorkout = useRef<Workout | null>(null);
  const saves = useSaveQueue(store);

  const { state, showActive } = useWorkoutStore({
    userId,
    attempt,
    store,
    latestWorkout,
    saves,
    refreshUnits,
  });

  const lastTimes = useLastTimes({
    store,
    active: state.kind === 'ready' ? state.active : null,
    attempt,
  });

  const history = {
    store,
    ready: state.kind === 'ready',
    idle: state.kind === 'ready' && state.active === null,
    attempt,
  };

  const records = useRecords(history);
  const past = usePastWorkouts(history);

  const { persist, holdLock, markFailed, isLocked, isMounted, whenSaved } = saves;
  // The actions are read by memoised list rows, so they keep their identity and look at the current state through these.
  const latestState = useLatest(state);
  const latestKickSync = useLatest(kickSync);

  const reload = useCallback(() => {
    async function afterPendingSaves() {
      await whenSaved();
      setAttempt((n) => n + 1);
    }

    void afterPendingSaves();
  }, [whenSaved]);

  const clearFocus = useCallback(() => setFocus(null), []);

  const start = useCallback(
    async (day?: RoutineDay) => {
      const current = latestState.current;

      if (
        isLocked() ||
        latestWorkout.current !== null ||
        current.kind !== 'ready' ||
        store.current === null
      ) {
        return false;
      }

      const id = WorkoutId.parse(uuidv7());
      const startedAt = Date.now();

      const workout: Workout =
        day === undefined
          ? { id, startedAt, finishedAt: null, exercises: [] }
          : workoutFromDay({ id, startedAt, day, unit: current.unit, newId: uuidv7 });

      return holdLock(async () => {
        try {
          await persist(workout);
          latestWorkout.current = workout;
          showActive(workout);

          return true;
        } catch {
          markFailed();

          return false;
        }
      });
    },
    [isLocked, holdLock, persist, markFailed, showActive, latestState],
  );

  const apply = useCallback(
    (update: (latest: Workout) => Workout | null) => {
      const latest = latestWorkout.current;

      if (!isMounted() || isLocked() || latest === null || latestState.current.kind !== 'ready') {
        return;
      }

      const updated = update(latest);

      if (updated === null) {
        return;
      }

      latestWorkout.current = updated;
      showActive(updated);
      void persist(updated).catch(() => {});
    },
    [isMounted, isLocked, persist, showActive, latestState],
  );

  const edit = useCallback(
    (change: WorkoutEdit) => {
      apply((latest) => applyWorkoutEdit(latest, change));
    },
    [apply],
  );

  const remove = useCallback(
    (removal: WorkoutRemoval) => {
      apply((latest) => removeWorkoutItem(latest, removal));
    },
    [apply],
  );

  const addExercise = useCallback(
    (exerciseId: Exercise['id']) => {
      const current = latestState.current;

      if (current.kind !== 'ready') {
        return;
      }

      const { unit } = current;

      apply((latest) => {
        const picked = pickExercise(latest, exerciseId, unit, {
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
      });
    },
    [apply, latestState],
  );

  const retry = useCallback(() => {
    const latest = latestWorkout.current;

    if (isLocked() || latest === null || latestState.current.kind !== 'ready') {
      return;
    }

    void persist(latest).catch(() => {});
  }, [isLocked, persist, latestState]);

  const finish = useCallback(async () => {
    const current = latestWorkout.current;

    if (isLocked() || current === null || latestState.current.kind !== 'ready') {
      return null;
    }

    return holdLock(async () => {
      // A clock moved back mid-workout would otherwise finish it before it started, which the server rejects.
      const workout = { ...current, finishedAt: Math.max(current.startedAt, Date.now()) };

      try {
        await persist(workout);
        latestKickSync.current();
        latestWorkout.current = null;
        setFocus(null);
        showActive(null);

        return workout.id;
      } catch {
        markFailed();

        return null;
      }
    });
  }, [isLocked, holdLock, persist, markFailed, showActive, latestState, latestKickSync]);

  const findWorkout = useCallback(
    async (id: WorkoutId) => (await store.current?.byId(id)) ?? null,
    [],
  );

  const { saving, error } = saves;

  const actions = useMemo<WorkoutActions>(
    () => ({
      state,
      lastTimes,
      records,
      past,
      saving,
      error,
      focus,
      clearFocus,
      reload,
      start,
      edit,
      remove,
      addExercise,
      retry,
      finish,
      findWorkout,
    }),
    [
      state,
      lastTimes,
      records,
      past,
      saving,
      error,
      focus,
      clearFocus,
      reload,
      start,
      edit,
      remove,
      addExercise,
      retry,
      finish,
      findWorkout,
    ],
  );

  const status: WorkoutStatus =
    state.kind === 'loading' || (state.kind === 'ready' && state.active !== null)
      ? { kind: 'in-progress' }
      : { kind: 'idle' };

  return (
    <WorkoutContext value={actions}>
      <WorkoutStatusContext value={status}>{children}</WorkoutStatusContext>
    </WorkoutContext>
  );
}
