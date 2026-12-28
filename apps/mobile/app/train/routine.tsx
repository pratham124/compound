import * as Haptics from 'expo-haptics';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';

import { HeaderMenuButton } from '../../src/components/SheetCloseButton.tsx';
import { uuidv7 } from '../../src/localDatabase/uuidv7.ts';
import {
  applyRoutineEdit,
  currentRoutine,
  MAX_DAYS,
  RoutineDayId,
  type Routine,
  type RoutineDay,
  type RoutineId,
} from '../../src/routines/routine.ts';
import { MissingRoutine } from '../../src/routines/MissingRoutine.tsx';
import { RoutineMenu, type RoutineAction } from '../../src/routines/RoutineMenu.tsx';
import { RoutinePage, type RefusedChange } from '../../src/routines/RoutinePages.tsx';
import { useRoutines } from '../../src/routines/RoutinesProvider.tsx';
import { nextWorkoutDay } from '../../src/workout/nextDay.ts';
import { useWorkouts } from '../../src/workout/WorkoutProvider.tsx';

export default function RoutineScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const headerHeight = useHeaderHeight();
  const { state, openDraft, makeCurrent, moveDay } = useRoutines();
  const { past } = useWorkouts();
  const [menuOpen, setMenuOpen] = useState(false);
  const [refused, setRefused] = useState<RefusedChange | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const routine =
    state.kind === 'ready' ? state.routines.find((candidate) => candidate.id === id) : undefined;

  const routineId = routine?.id;

  const openDay = useCallback(
    (day: RoutineDay) =>
      router.push({ pathname: '/train/routine-day', params: { routine: id, day: day.id } }),
    [router, id],
  );

  const move = useCallback(
    (dayId: RoutineDayId, to: number) => {
      async function save(from: RoutineId) {
        setRefused((await moveDay(from, dayId, to)) ? null : 'move');
      }

      if (routineId !== undefined) {
        void save(routineId);
      }
    },
    [routineId, moveDay],
  );

  if (state.kind !== 'ready' || routine === undefined) {
    return <MissingRoutine loading={state.kind === 'loading'} />;
  }

  const current = currentRoutine(state.routines)?.id === routine.id;
  const next = current && past.kind === 'ready' ? nextWorkoutDay(routine, past.workouts) : null;

  async function follow({ id: chosen, name }: Routine) {
    void Haptics.selectionAsync();
    setRefused(null);

    const saved = await makeCurrent(chosen);

    // The person went back while it was saving, so this would speak or buzz on another screen.
    if (!mounted.current) {
      return;
    }

    if (saved) {
      AccessibilityInfo.announceForAccessibility(`${name} is now the active routine`);
    } else {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setRefused('set-active');
    }
  }

  function act(on: Routine, action: RoutineAction) {
    switch (action) {
      case 'set-active':
        void follow(on);
        break;
      case 'edit':
        openDraft(on);
        router.push('/train/new-routine');
        break;
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <HeaderMenuButton label="Routine options" onPress={() => setMenuOpen(true)} />
          ),
        }}
      />
      <RoutinePage
        routine={routine}
        nextDayId={next?.day.id ?? null}
        refused={refused}
        addDayDisabled={routine.days.length >= MAX_DAYS}
        onOpenDay={openDay}
        onMoveDay={move}
        onAddDay={() => {
          const added = RoutineDayId.parse(uuidv7());

          openDraft(applyRoutineEdit(routine, { kind: 'add-day', dayId: added }));
          router.push({ pathname: '/train/new-routine', params: { day: added } });
        }}
      />
      <RoutineMenu
        active={current}
        visible={menuOpen}
        // Only iOS draws the page under its header.
        top={Platform.OS === 'ios' ? headerHeight : 0}
        onAction={(action) => act(routine, action)}
        onDismiss={() => setMenuOpen(false)}
      />
    </View>
  );
}
