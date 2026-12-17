import { useCallback, useEffect, useState, type RefObject } from 'react';

import { useWorkoutStoreFactory } from './WorkoutStoreContext.ts';
import type { SaveQueue } from './useSaveQueue.ts';
import type { WeightUnit, Workout } from './workout.ts';
import type { WorkoutStore } from './workoutStore.ts';

export type WorkoutState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; active: Workout | null; unit: WeightUnit };

export type RefreshUnits = (store: WorkoutStore, isCurrent: () => boolean) => Promise<WeightUnit>;

type UseWorkoutStoreParams = {
  userId: string | null;
  /** Bumped to read the database again. */
  attempt: number;
  /** Set to the opened store once it is ready. */
  store: RefObject<WorkoutStore | null>;
  /** Replaced with the database's active workout, unless something was edited while it was being read. */
  latestWorkout: RefObject<Workout | null>;
  saves: Pick<SaveQueue, 'snapshot' | 'unchangedSince' | 'isMounted'>;
  refreshUnits?: RefreshUnits | undefined;
};

/** Opens this account's database and reads its active workout and unit, then refreshes the unit from the server. */
export function useWorkoutStore({
  userId,
  attempt,
  store,
  latestWorkout,
  saves,
  refreshUnits,
}: UseWorkoutStoreParams) {
  const openStore = useWorkoutStoreFactory();
  const [state, setState] = useState<WorkoutState>({ kind: 'loading' });
  const { snapshot, unchangedSince, isMounted } = saves;

  useEffect(() => {
    let cancelled = false;
    const isCurrent = () => !cancelled && isMounted();
    const beforeRead = snapshot();

    async function loadWorkouts(id: string) {
      try {
        const opened = await openStore(id);
        const [active, unit] = await Promise.all([opened.active(), opened.unit()]);

        if (cancelled) {
          return;
        }

        store.current = opened;

        if (unchangedSince(beforeRead)) {
          latestWorkout.current = active;
        }

        setState({ kind: 'ready', active: latestWorkout.current, unit });
        void refreshUnitFromServer(opened);
      } catch {
        if (!cancelled) {
          setState({ kind: 'failed' });
        }
      }
    }

    async function refreshUnitFromServer(opened: WorkoutStore) {
      if (refreshUnits === undefined) {
        return;
      }

      try {
        const freshUnit = await refreshUnits(opened, isCurrent);

        if (!cancelled) {
          setState((previous) =>
            previous.kind === 'ready' ? { ...previous, unit: freshUnit } : previous,
          );
        }
      } catch {
        // Offline or the server is down: the unit saved on the phone stays.
      }
    }

    if (userId === null) {
      setState({ kind: 'ready', active: null, unit: 'kg' });

      return;
    }

    void loadWorkouts(userId);

    return () => {
      cancelled = true;
    };
  }, [userId, attempt, openStore, refreshUnits]);

  const showActive = useCallback((active: Workout | null) => {
    setState((previous) => (previous.kind === 'ready' ? { ...previous, active } : previous));
  }, []);

  return { state, showActive };
}
