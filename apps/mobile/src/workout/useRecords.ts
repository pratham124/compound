import { useEffect, useState, type RefObject } from 'react';

import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { noPersonalRecords, type PersonalRecords } from './personalRecords.ts';
import type { WorkoutStore } from './workoutStore.ts';

/** Every exercise's PRs from finished workouts, read again on reload and when a workout finishes. */
export function useRecords({
  store,
  ready,
  idle,
  attempt,
}: {
  store: RefObject<WorkoutStore | null>;
  ready: boolean;
  idle: boolean;
  attempt: number;
}) {
  const catalogue = useCatalogue();
  const [records, setRecords] = useState<PersonalRecords>(noPersonalRecords);

  useEffect(() => {
    const opened = store.current;

    if (!ready || opened === null) {
      setRecords(noPersonalRecords);

      return;
    }

    let cancelled = false;

    async function readRecords(database: WorkoutStore) {
      try {
        const storedRecords = await database.records(catalogue);

        if (!cancelled) {
          setRecords(storedRecords);
        }
      } catch {
        // Records that can't be read show none rather than stale ones, and no set in the logger is best yet.
        if (!cancelled) {
          setRecords(noPersonalRecords);
        }
      }
    }

    void readRecords(opened);

    return () => {
      cancelled = true;
    };
  }, [ready, idle, attempt, catalogue]);

  return records;
}
