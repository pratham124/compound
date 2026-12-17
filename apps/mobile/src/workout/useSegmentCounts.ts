import { useMemo } from 'react';

import type { Workout } from './workout.ts';

/** How many sets each exercise has. `workout.exercises` is a new array on every keystroke, so the result is keyed on the counts themselves. */
export function useSegmentCounts(workout: Workout): readonly number[] {
  const key = workout.exercises.map((exercise) => exercise.sets.length).join(',');

  return useMemo(() => (key === '' ? [] : key.split(',').map(Number)), [key]);
}
