import { UserId } from '@compound/contracts';
import { createContext, useContext } from 'react';

import { workoutDatabase } from '../workout/deviceWorkoutStore.ts';
import { createRoutineStore, type RoutineStore } from './routineStore.ts';

export async function deviceRoutineStore(userId: string): Promise<RoutineStore> {
  return createRoutineStore(await workoutDatabase(), UserId.parse(userId));
}

export const RoutineStoreContext = createContext(deviceRoutineStore);

export function useRoutineStoreFactory() {
  return useContext(RoutineStoreContext);
}
