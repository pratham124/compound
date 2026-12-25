import type { ReactNode } from 'react';

import { AccountCustomExercises } from '../exercises/CustomExercisesProvider.tsx';
import { AccountRoutines } from '../routines/RoutinesProvider.tsx';
import { AccountWorkouts } from './WorkoutProvider.tsx';

export function WorkoutTestProvider({ children }: { children: ReactNode }) {
  return (
    <AccountCustomExercises userId={null}>
      <AccountWorkouts userId={null}>
        <AccountRoutines userId={null}>{children}</AccountRoutines>
      </AccountWorkouts>
    </AccountCustomExercises>
  );
}
