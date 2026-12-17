import { renderHook } from '@testing-library/react-native';

import { useSegmentCounts } from './useSegmentCounts.ts';
import { Workout } from './workout.ts';

function pushups(reps: string, sets: number) {
  return Workout.parse({
    id: '00000000-0000-4000-8000-000000000003',
    startedAt: 1000,
    finishedAt: null,
    exercises: [
      {
        id: '00000000-0000-4000-8000-000000000004',
        exerciseId: 'Pushups',
        sets: Array.from({ length: sets }, (_, index) => ({
          id: `00000000-0000-4000-8000-00000000010${index}`,
          reps,
          weight: '',
          unit: 'kg',
          done: false,
        })),
      },
    ],
  });
}

it('counts the sets of each exercise, and stays the same array through keystrokes until a set is added', async () => {
  const { result, rerender } = await renderHook(
    ({ workout }: { workout: Workout }) => useSegmentCounts(workout),
    { initialProps: { workout: pushups('8', 2) } },
  );

  const first = result.current;

  expect(first).toEqual([2]);
  await rerender({ workout: pushups('81', 2) });
  expect(result.current).toBe(first);
  await rerender({ workout: pushups('81', 3) });
  expect(result.current).toEqual([3]);
});

it('has no segments for a workout with no exercises', async () => {
  const { result } = await renderHook(() =>
    useSegmentCounts({ ...pushups('8', 1), exercises: [] }),
  );

  expect(result.current).toEqual([]);
});
