import type { Exercise } from '@compound/contracts';
import { StyleSheet, View } from 'react-native';

import type { Routine } from '../routines/routine.ts';
import type { RoutinesState } from '../routines/RoutinesProvider.tsx';
import { layout } from '../theme/tokens.ts';
import { NextDaySection } from './trainSections/NextDaySection.tsx';
import { PastWorkoutsSection } from './trainSections/PastWorkoutsSection.tsx';
import { PersonalRecordsSection } from './trainSections/PersonalRecordsSection.tsx';
import { RoutinesSection } from './trainSections/RoutinesSection.tsx';
import { StartWorkoutRow } from './trainSections/StartWorkoutRow.tsx';
import type { Arrival } from './trainSections/WorkoutDot.tsx';
import type { DayKey, PastWorkoutsState } from './pastWorkouts.ts';
import type { PersonalRecords } from './personalRecords.ts';
import type { WeightUnit } from './workout.ts';

type TrainHomeProps = {
  starting: boolean;
  disabled: boolean;
  onStart: () => void;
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
  starting,
  disabled,
  onStart,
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
  // Which day is next comes with the current routine (#59); until then the card only invites a first routine.
  const noRoutines = routines.kind === 'ready' && routines.routines.length === 0;

  return (
    <View style={styles.sections}>
      {noRoutines ? <NextDaySection onNewRoutine={onNewRoutine} /> : null}
      <StartWorkoutRow starting={starting} disabled={disabled} onStart={onStart} />
      <PastWorkoutsSection
        past={past}
        onOpen={onOpenPast}
        onRetry={onRetryPast}
        arrival={arrival}
      />
      <RoutinesSection
        routines={routines}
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
