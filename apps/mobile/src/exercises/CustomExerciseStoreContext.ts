import { UserId } from '@compound/contracts';
import { createContext, useContext } from 'react';

import { getLocalDatabase } from '../localDatabase/getLocalDatabase.ts';
import { createCustomExerciseStore, type CustomExerciseStore } from './customExerciseStore.ts';

async function deviceCustomExerciseStore(userId: string): Promise<CustomExerciseStore> {
  return createCustomExerciseStore(await getLocalDatabase(), UserId.parse(userId));
}

export const CustomExerciseStoreContext = createContext(deviceCustomExerciseStore);

export function useCustomExerciseStoreFactory() {
  return useContext(CustomExerciseStoreContext);
}
