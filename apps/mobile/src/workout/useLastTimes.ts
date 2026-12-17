import { useEffect, useState, type RefObject } from 'react';

import { noLastTimes, type LastTimes } from './lastTime.ts';
import type { Workout } from './workout.ts';
import type { WorkoutStore } from './workoutStore.ts';

/** What was done last time for each exercise in the active workout. */
export function useLastTimes({
  store,
  active,
  attempt,
}: {
  store: RefObject<WorkoutStore | null>;
  active: Workout | null;
  attempt: number;
}) {
  const [lastTimes, setLastTimes] = useState<LastTimes>(noLastTimes);

  const exerciseIds =
    active === null ? [] : [...new Set(active.exercises.map((exercise) => exercise.exerciseId))];

  // The effect reruns only when the set of exercises changes, not on every edit that rebuilds the array.
  const exerciseKey = exerciseIds.join('\n');

  useEffect(() => {
    const opened = store.current;

    if (opened === null || exerciseIds.length === 0) {
      setLastTimes(noLastTimes);

      return;
    }

    let cancelled = false;

    async function readLastTimes(database: WorkoutStore) {
      try {
        const found = await database.lastTimes(exerciseIds);

        if (!cancelled) {
          setLastTimes(found);
        }
      } catch {
        // History that can't be read shows nothing from last time rather than older numbers; logging carries on.
        if (!cancelled) {
          setLastTimes(noLastTimes);
        }
      }
    }

    void readLastTimes(opened);

    return () => {
      cancelled = true;
    };
  }, [exerciseKey, attempt]);

  return lastTimes;
}
