import { z } from 'zod';

/** Sources that customize how `/exercises/[id]` is presented or labelled in the stack header. */
export const ExerciseRouteFrom = z.enum(['workout', 'routine-day']);

export type ExerciseRouteFrom = z.infer<typeof ExerciseRouteFrom>;

export const ExerciseRouteParams = z.object({ from: ExerciseRouteFrom });

export type ExerciseHeaderOptions =
  | { presentation: 'modal'; headerBackVisible: false }
  | { headerBackTitle: 'Back'; headerBackButtonDisplayMode: 'minimal' }
  | { headerBackTitle: 'Exercises' };

export function exerciseRouteOptions(from: ExerciseRouteFrom | undefined): ExerciseHeaderOptions {
  switch (from) {
    case 'workout':
      return { presentation: 'modal', headerBackVisible: false };
    case 'routine-day':
      return { headerBackTitle: 'Back', headerBackButtonDisplayMode: 'minimal' };
    case undefined:
      return { headerBackTitle: 'Exercises' };
    default: {
      const _exhaustive: never = from;

      return _exhaustive;
    }
  }
}
