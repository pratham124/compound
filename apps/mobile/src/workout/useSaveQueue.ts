import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

import type { Workout } from './workout.ts';
import type { WorkoutStore } from './workoutStore.ts';

/** What the save queue looked like at one moment, to tell later whether anything was edited or saved since. */
export type SaveSnapshot = { version: number; allSaved: boolean };

/**
 * Writes the workout to the database one save at a time, in the order they were asked for.
 * Each write waits for the one before it, `saving` clears only when the newest write ends, and a failed write sets `error` until a later one succeeds.
 */
export function useSaveQueue(store: RefObject<WorkoutStore | null>) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const queue = useRef(Promise.resolve());
  const locked = useRef(false);
  const mounted = useRef(true);
  const version = useRef(0);
  const savedVersion = useRef(0);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const persist = useCallback(
    (workout: Workout) => {
      const opened = store.current;

      if (opened === null) {
        return Promise.reject(new Error('Database is not ready'));
      }

      setSaving(true);
      const writingVersion = ++version.current;
      const previous = queue.current;

      async function writeAfterPrevious(database: WorkoutStore) {
        await previous;
        await database.save(workout);
      }

      async function trackOutcome(write: Promise<void>) {
        try {
          await write;
          savedVersion.current = writingVersion;

          if (mounted.current) {
            setError(false);
          }
        } catch {
          if (mounted.current) {
            setError(true);
          }
        }

        if (mounted.current && version.current === writingVersion) {
          setSaving(false);
        }
      }

      const write = writeAfterPrevious(opened);

      queue.current = trackOutcome(write);

      return write;
    },
    [store],
  );

  const whenSaved = useCallback(() => queue.current, []);
  const isMounted = useCallback(() => mounted.current, []);
  const isLocked = useCallback(() => locked.current, []);

  /** Runs a start or finish with every other edit refused until it ends. */
  const holdLock = useCallback(async <T>(task: () => Promise<T>): Promise<T> => {
    locked.current = true;

    try {
      return await task();
    } finally {
      locked.current = false;
    }
  }, []);

  const snapshot = useCallback(
    (): SaveSnapshot => ({
      version: version.current,
      allSaved: savedVersion.current === version.current && !locked.current,
    }),
    [],
  );

  // The database copy is only newer than memory if nothing was edited or saved while it was being read.
  const unchangedSince = useCallback(
    (before: SaveSnapshot) =>
      before.allSaved &&
      version.current === before.version &&
      savedVersion.current === before.version &&
      !locked.current,
    [],
  );

  const markFailed = useCallback(() => setError(true), []);

  return {
    saving,
    error,
    markFailed,
    persist,
    whenSaved,
    isMounted,
    isLocked,
    holdLock,
    snapshot,
    unchangedSince,
  };
}

export type SaveQueue = ReturnType<typeof useSaveQueue>;
