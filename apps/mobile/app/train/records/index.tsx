import type { Exercise } from '@compound/contracts';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';

import { PersonalRecordList } from '../../../src/workout/PersonalRecordList.tsx';
import { useWorkouts } from '../../../src/workout/WorkoutProvider.tsx';

export default function PersonalRecordsScreen() {
  const router = useRouter();
  const { records, state } = useWorkouts();

  const open = useCallback(
    (id: Exercise['id']) => router.push({ pathname: '/train/records/[id]', params: { id } }),
    [router],
  );

  return (
    <PersonalRecordList
      records={records}
      unit={state.kind === 'ready' ? state.unit : 'kg'}
      onOpen={open}
    />
  );
}
