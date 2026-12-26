import type { ReactNode } from 'react';

import { CustomExercise } from './customExercise.ts';
import { AccountCustomExercises } from './CustomExercisesProvider.tsx';
import type { CustomExerciseStore } from './customExerciseStore.ts';
import { CustomExerciseStoreContext } from './CustomExerciseStoreContext.ts';

export const ownExercise = CustomExercise.parse({
  id: '01930000-0000-7000-8000-000000000011',
  name: 'Landmine twist',
  primaryMuscle: 'abdominals',
  equipment: 'barbell',
});

const store: CustomExerciseStore = { list: async () => [ownExercise], save: async () => {} };
const openStore = async () => store;

/** For tests: a signed-in person whose only exercise of their own is `ownExercise`. */
export function WithOwnExercise({ children }: { children: ReactNode }) {
  return (
    <CustomExerciseStoreContext value={openStore}>
      <AccountCustomExercises userId="person">{children}</AccountCustomExercises>
    </CustomExerciseStoreContext>
  );
}
