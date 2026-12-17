import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { SheetEditButton } from '../../src/components/SheetCloseButton.tsx';
import { uuidv7 } from '../../src/localDatabase/uuidv7.ts';
import { applyRoutineEdit, MAX_DAYS, RoutineDayId } from '../../src/routines/routine.ts';
import { RoutinePage } from '../../src/routines/RoutinePages.tsx';
import { useRoutines } from '../../src/routines/RoutinesProvider.tsx';
import { MissingRoutine } from '../../src/routines/MissingRoutine.tsx';

export default function RoutineScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { state, openDraft } = useRoutines();

  const routine =
    state.kind === 'ready' ? state.routines.find((candidate) => candidate.id === id) : undefined;

  if (routine === undefined) {
    return <MissingRoutine loading={state.kind === 'loading'} />;
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <SheetEditButton
              label="Edit routine"
              onPress={() => {
                openDraft(routine);
                router.push('/train/new-routine');
              }}
            />
          ),
        }}
      />
      <RoutinePage
        routine={routine}
        addDayDisabled={routine.days.length >= MAX_DAYS}
        onOpenDay={(day) =>
          router.push({
            pathname: '/train/routine-day',
            params: { routine: routine.id, day: day.id },
          })
        }
        onAddDay={() => {
          const added = RoutineDayId.parse(uuidv7());

          openDraft(applyRoutineEdit(routine, { kind: 'add-day', dayId: added }));
          router.push({ pathname: '/train/new-routine', params: { day: added } });
        }}
      />
    </>
  );
}
