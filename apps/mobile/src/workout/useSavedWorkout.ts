import { useEffect, useState } from 'react';

import { WorkoutId, type Workout } from './workout.ts';
import { useWorkouts } from './WorkoutProvider.tsx';

/** The workout a screen's link names, read from the phone's database; null until it has loaded. */
export function useSavedWorkout(id: string | undefined) {
  const { findWorkout, state } = useWorkouts();
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const parsed = WorkoutId.safeParse(id);

    if (state.kind === 'failed' || !parsed.success) {
      setFailed(true);

      return;
    }

    if (state.kind === 'loading') {
      return;
    }

    void findWorkout(parsed.data).then(
      (saved) => {
        if (!cancelled) {
          setWorkout(saved);
          setFailed(saved === null);
        }
      },
      () => !cancelled && setFailed(true),
    );

    return () => {
      cancelled = true;
    };
  }, [id, state.kind, findWorkout]);

  return { workout, failed };
}
