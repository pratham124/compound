import { UserId } from '@compound/contracts';
import { createContext, useContext } from 'react';

import { getLocalDatabase } from '../localDatabase/getLocalDatabase.ts';
import { createRoutineStore, type RoutineStore } from './routineStore.ts';

export async function deviceRoutineStore(userId: string): Promise<RoutineStore> {
  return createRoutineStore(await getLocalDatabase(), UserId.parse(userId));
}

export const RoutineStoreContext = createContext(deviceRoutineStore);

export function useRoutineStoreFactory() {
  return useContext(RoutineStoreContext);
}
