import { useSyncExternalStore } from 'react';

import type { WeightUnit, Workout } from './workout.ts';

export type FinishedWorkoutSnapshot = { workout: Workout; unit: WeightUnit };

let held: FinishedWorkoutSnapshot | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function currentSnapshot(): FinishedWorkoutSnapshot | null {
  return held;
}

/** Keeps the finished workout frozen on Train while `/train/workout-finished` animates in over it. */
export function holdFinishedWorkout(snapshot: FinishedWorkoutSnapshot) {
  held = snapshot;
  notify();
}

/** Releases the visual hold once `/train/workout-finished` has covered Train, or on failure/return. */
export function releaseFinishedWorkoutHold() {
  if (held === null) {
    return;
  }

  held = null;
  notify();
}

export function useFinishedWorkoutHold(): FinishedWorkoutSnapshot | null {
  return useSyncExternalStore(subscribe, currentSnapshot, currentSnapshot);
}
