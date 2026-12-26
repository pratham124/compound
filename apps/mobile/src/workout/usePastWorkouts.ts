import { useEffect, useState, type RefObject } from 'react';

import type { PastWorkoutsState } from './pastWorkouts.ts';
import type { WorkoutStore } from './workoutStore.ts';

/** Every finished workout without its sets, read again on reload and when a workout finishes. The last list stays while it's read again. */
export function usePastWorkouts({
  store,
  ready,
  idle,
  attempt,
}: {
  store: RefObject<WorkoutStore | null>;
  ready: boolean;
  idle: boolean;
  attempt: number;
}): PastWorkoutsState {
  const [past, setPast] = useState<PastWorkoutsState>({ kind: 'loading' });

  useEffect(() => {
    if (!ready) {
      setPast({ kind: 'loading' });

      return;
    }

    const opened = store.current;

    if (opened === null) {
      setPast({ kind: 'ready', workouts: [] });

      return;
    }

    let cancelled = false;

    async function readPast(database: WorkoutStore) {
      try {
        const workouts = await database.past();

        if (!cancelled) {
          setPast({ kind: 'ready', workouts });
        }
      } catch {
        if (!cancelled) {
          setPast({ kind: 'failed' });
        }
      }
    }

    void readPast(opened);

    return () => {
      cancelled = true;
    };
  }, [ready, idle, attempt]);

  return past;
}
