import type { Exercise } from '@compound/contracts';
import { StyleSheet, View } from 'react-native';

import { currentRoutine, type Routine, type RoutineDayId } from '../routines/routine.ts';
import type { RoutinesState } from '../routines/RoutinesProvider.tsx';
import { layout } from '../theme/tokens.ts';
import { useNow } from '../today/useNow.ts';
import { DoneTodaySection, NextDaySection } from './trainSections/NextDaySection.tsx';
import { NoRoutinesSection } from './trainSections/NoRoutinesSection.tsx';
import { PastWorkoutsSection } from './trainSections/PastWorkoutsSection.tsx';
import { PersonalRecordsSection } from './trainSections/PersonalRecordsSection.tsx';
import { RoutinesSection } from './trainSections/RoutinesSection.tsx';
import { StartWorkoutRow } from './trainSections/StartWorkoutRow.tsx';
import type { Arrival } from './trainSections/WorkoutDot.tsx';
import type { DayKey, PastWorkoutsState } from './pastWorkouts.ts';
import type { PersonalRecords } from './personalRecords.ts';
import { nextWorkoutDay, workoutFinishedToday } from './nextDay.ts';
import type { WeightUnit } from './workout.ts';
import type { DayToStart } from './workoutFromDay.ts';

type TrainHomeProps = {
  /** Whether Train is showing, not under another tab or screen. */
  onScreen?: boolean;
  /** An empty workout is starting. */
  starting: boolean;
  /** The routine day that is starting. */
  startingDay: RoutineDayId | null;
  disabled: boolean;
  onStart: () => void;
  onStartDay: (from: DayToStart) => void;
  past: PastWorkoutsState;
  onOpenPast: (day: DayKey | null) => void;
  onRetryPast: () => void;
  arrival?: Arrival | null;
  records: PersonalRecords;
  unit: WeightUnit;
  onOpenRecord: (id: Exercise['id']) => void;
  onSeeAllRecords: () => void;
  routines: RoutinesState;
  onNewRoutine: () => void;
  onOpenRoutine: (routine: Routine) => void;
  onRetryRoutines: () => void;
};

export function TrainHome({
  onScreen = true,
  starting,
  startingDay,
  disabled,
  onStart,
  onStartDay,
  past,
  onOpenPast,
  onRetryPast,
  arrival = null,
  records,
  unit,
  onOpenRecord,
  onSeeAllRecords,
  routines,
  onNewRoutine,
  onOpenRoutine,
  onRetryRoutines,
}: TrainHomeProps) {
  const now = useNow();
  const noRoutines = routines.kind === 'ready' && routines.routines.length === 0;
  const current = routines.kind === 'ready' ? currentRoutine(routines.routines) : null;

  const next =
    current !== null && past.kind === 'ready' ? nextWorkoutDay(current, past.workouts) : null;

  const finished =
    current !== null && past.kind === 'ready'
      ? workoutFinishedToday(current, past.workouts, now)
      : null;

  // A second start would be refused, but the screen would show it as the one starting and Retry would start it.
  const cannotStart = disabled || starting || startingDay !== null;

  return (
    <View style={styles.sections}>
      {noRoutines ? <NoRoutinesSection onNewRoutine={onNewRoutine} /> : null}
      {finished === null ? null : <DoneTodaySection finished={finished} next={next?.day ?? null} />}
      {current === null || next === null || finished !== null ? null : (
        <NextDaySection
          routine={current}
          day={next.day}
          number={next.number}
          starting={startingDay === next.day.id}
          disabled={cannotStart}
          onStart={() => onStartDay({ routine: current, day: next.day })}
        />
      )}
      <StartWorkoutRow starting={starting} disabled={cannotStart} onStart={onStart} />
      <PastWorkoutsSection
        past={past}
        onOpen={onOpenPast}
        onRetry={onRetryPast}
        arrival={arrival}
      />
      <RoutinesSection
        routines={routines}
        current={current}
        nextDay={next?.day ?? null}
        onScreen={onScreen}
        onNewRoutine={onNewRoutine}
        onOpenRoutine={onOpenRoutine}
        onRetry={onRetryRoutines}
      />
      <PersonalRecordsSection
        records={records}
        unit={unit}
        onOpenRecord={onOpenRecord}
        onSeeAll={onSeeAllRecords}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sections: { gap: layout.cardGap },
});
