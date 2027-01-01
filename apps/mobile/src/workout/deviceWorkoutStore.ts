import { UserId } from '@compound/contracts';

import { getLocalDatabase } from '../localDatabase/getLocalDatabase.ts';
import { createWorkoutStore } from './workoutStore.ts';

export async function deviceWorkoutStore(userId: string) {
  return createWorkoutStore(await getLocalDatabase(), UserId.parse(userId));
}
