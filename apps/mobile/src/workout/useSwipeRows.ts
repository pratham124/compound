import { useCallback, useRef } from 'react';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import type { WorkoutSetId } from './workout.ts';

/** Keeps the swipe handles of a card's rows so that opening one row can close the others. Both callbacks keep their identity. */
export function useSwipeRows() {
  const rows = useRef(new Map<WorkoutSetId, SwipeableMethods>());

  const closeOtherRows = useCallback((openId: WorkoutSetId) => {
    for (const [id, row] of rows.current) {
      if (id !== openId) {
        row.close();
      }
    }
  }, []);

  const registerRow = useCallback((setId: WorkoutSetId, methods: SwipeableMethods | null) => {
    if (methods === null) {
      rows.current.delete(setId);
    } else {
      rows.current.set(setId, methods);
    }
  }, []);

  return { closeOtherRows, registerRow };
}
