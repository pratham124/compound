import type { ReactNode } from 'react';

import { AccountRoutines } from '../routines/RoutinesProvider.tsx';
import { AccountWorkouts } from './WorkoutProvider.tsx';

export function WorkoutTestProvider({ children }: { children: ReactNode }) {
  return (
    <AccountWorkouts userId={null}>
      <AccountRoutines userId={null}>{children}</AccountRoutines>
    </AccountWorkouts>
  );
}
