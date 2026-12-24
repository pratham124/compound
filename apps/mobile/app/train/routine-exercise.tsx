import type { Exercise } from '@compound/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SheetBar } from '../../src/components/SheetBar.tsx';
import { ExerciseList } from '../../src/exercises/ExerciseList.tsx';
import { uuidv7 } from '../../src/localDatabase/uuidv7.ts';
import { RoutineDayId, RoutineExerciseId } from '../../src/routines/routine.ts';
import { useRoutines } from '../../src/routines/RoutinesProvider.tsx';
import { useAppearance } from '../../src/theme/useAppearance.ts';

export default function RoutineExerciseScreen() {
  const { day, swap } = useLocalSearchParams<{ day: string; swap?: string }>();
  const { draft, editDraft } = useRoutines();
  const router = useRouter();
  const { palette } = useAppearance();
  const dayId = RoutineDayId.safeParse(day);
  const swapRow = RoutineExerciseId.safeParse(swap);

  const inDay = useMemo(() => {
    if (!dayId.success || draft === null) {
      return new Set<Exercise['id']>();
    }

    const target = draft.days.find((candidate) => candidate.id === dayId.data);

    return new Set(target?.exercises.map((exercise) => exercise.exerciseId) ?? []);
  }, [dayId.success, dayId.data, draft]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }}>
      <SheetBar title="Add exercise" onClose={() => router.back()} />
      <ExerciseList
        compact
        inDay={inDay}
        onSelect={(exerciseId) => {
          if (swapRow.success) {
            editDraft({ kind: 'swap-exercise', rowId: swapRow.data, exerciseId });
          } else if (dayId.success) {
            editDraft({
              kind: 'add-exercise',
              dayId: dayId.data,
              rowId: RoutineExerciseId.parse(uuidv7()),
              exerciseId,
            });
          }

          router.back();
        }}
      />
    </SafeAreaView>
  );
}
