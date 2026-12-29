import { useRouter } from 'expo-router';
import { memo, useCallback } from 'react';
import { StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated from 'react-native-reanimated';

import { PressableScale } from '../components/PressableScale.tsx';
import { displayLabel } from '../exercises/catalogue.ts';
import { openHint } from '../exercises/customExercise.ts';
import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { uuidv7 } from '../localDatabase/uuidv7.ts';
import { layout, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { ExerciseHeader } from './ExerciseHeader.tsx';
import { lastTimeParams, type LastTime } from './lastTime.ts';
import { LastTimeButton } from './LastTimeButton.tsx';
import type { BestSets } from './personalRecords.ts';
import { closeGap } from './loggerMotion.ts';
import { SetRow, setColumn } from './SetRow.tsx';
import { weightColumn } from './weightField.ts';
import { useFlash } from './useFlash.ts';
import { useSwipeRows } from './useSwipeRows.ts';
import {
  WorkoutSetId,
  type WeightUnit,
  type WorkoutExercise,
  type WorkoutExerciseId,
} from './workout.ts';
import type { WorkoutEdit } from './workoutEdit.ts';
import { showWorkoutMenu } from './workoutMenu.ts';
import type { WorkoutRemoval } from './workoutRemoval.ts';

type ExerciseCardProps = {
  exercise: WorkoutExercise;
  lastTime: LastTime | undefined;
  unit: WeightUnit;
  disabled: boolean;
  flashToken: number;
  /** The set to highlight as up next, or null when it is in another card. */
  upNext: WorkoutSetId | null;
  /** The only set left in the workout, or null when it is in another card or more than one is left. */
  finalSet: WorkoutSetId | null;
  bestSets: BestSets;
  editableWhenTicked?: boolean;
  onLaidOut: (id: WorkoutExerciseId, top: number) => void;
  onEdit: (edit: WorkoutEdit) => void;
  onRemove: (removal: WorkoutRemoval) => void;
};

export const ExerciseCard = memo(function ExerciseCard({
  exercise,
  lastTime,
  unit,
  disabled,
  flashToken,
  upNext,
  finalSet,
  bestSets,
  editableWhenTicked = false,
  onLaidOut,
  onEdit,
  onRemove,
}: ExerciseCardProps) {
  const { palette } = useAppearance();
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const large = fontScale >= layout.largerTextFrom;
  const catalogue = useCatalogue();
  const entry = catalogue.find(exercise.exerciseId);
  const bodyOnly = catalogue.isBodyOnly(exercise.exerciseId);
  const name = catalogue.nameOf(exercise.exerciseId);
  const equipment = entry === undefined ? null : displayLabel(entry.equipment);
  const addSetLabel = `Add set to ${entry?.name ?? 'exercise'}`;
  const cardStyle = useFlash(flashToken);
  const { closeOtherRows, registerRow } = useSwipeRows();
  const exerciseId = exercise.id;

  const reportLayout = useCallback(
    (event: LayoutChangeEvent) => {
      onLaidOut(exerciseId, event.nativeEvent.layout.y);
    },
    [onLaidOut, exerciseId],
  );

  const openDetails = useCallback(() => {
    if (entry !== undefined) {
      router.push({ pathname: '/exercises/[id]', params: { id: entry.id, from: 'workout' } });
    }
  }, [router, entry]);

  const openMenu = useCallback(() => {
    showWorkoutMenu(exercise, name, onRemove);
  }, [exercise, name, onRemove]);

  const addSet = useCallback(() => {
    onEdit({ kind: 'add-set', exerciseId, setId: WorkoutSetId.parse(uuidv7()), unit });
  }, [onEdit, exerciseId, unit]);

  const removeSet = useCallback(
    (setId: WorkoutSetId) => {
      onRemove({ kind: 'set', exerciseId, setId });
    },
    [onRemove, exerciseId],
  );

  const showLastTime = useCallback(() => {
    if (lastTime !== undefined) {
      router.push({
        pathname: '/train/last-time',
        params: lastTimeParams({ exerciseId: exercise.exerciseId, unit, lastTime }),
      });
    }
  }, [router, exercise.exerciseId, unit, lastTime]);

  return (
    <Animated.View layout={closeGap} onLayout={reportLayout} style={[styles.card, cardStyle]}>
      <ExerciseHeader
        name={name}
        equipment={equipment}
        openHint={entry === undefined ? null : openHint(entry)}
        disabled={disabled}
        onOpen={openDetails}
        onOpenMenu={openMenu}
      />
      {lastTime === undefined ? null : (
        <LastTimeButton lastTime={lastTime} disabled={disabled} onPress={showLastTime} />
      )}
      <View
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={[styles.tableRow, styles.tableHeader]}
      >
        <Text
          style={[
            type.caption,
            setColumn.normal,
            large ? setColumn.large : null,
            { color: palette.secondary },
          ]}
        >
          Set
        </Text>
        <Text
          style={[
            type.caption,
            styles.flexColumn,
            styles.columnTitle,
            { color: palette.secondary },
          ]}
        >
          {weightColumn({ bodyOnly, unit })}
        </Text>
        <Text
          style={[
            type.caption,
            styles.flexColumn,
            styles.columnTitle,
            { color: palette.secondary },
          ]}
        >
          Reps
        </Text>
        <View style={styles.checkColumn} />
      </View>
      {exercise.sets.map((set, index) => (
        <SetRow
          key={set.id}
          exerciseId={exerciseId}
          set={set}
          index={index}
          upNext={set.id === upNext}
          bodyOnly={bodyOnly}
          best={bestSets.ticked.has(set.id)}
          bestIfTicked={bestSets.unticked.has(set.id)}
          finishesWorkout={set.id === finalSet}
          editableWhenTicked={editableWhenTicked}
          unit={unit}
          disabled={disabled}
          onEdit={onEdit}
          onRemove={removeSet}
          onOpen={closeOtherRows}
          register={registerRow}
        />
      ))}
      <Animated.View layout={closeGap}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={addSetLabel}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={addSet}
          style={styles.addSet}
        >
          <Text style={[type.callout, styles.strong, { color: palette.accent }]}>Add set</Text>
        </PressableScale>
      </Animated.View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, padding: layout.cardPadding, gap: space.xxs },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tableHeader: { marginTop: space.md },
  columnTitle: { textAlign: 'center' },
  flexColumn: { flex: 1, minWidth: 0 },
  checkColumn: { width: layout.minTouch },
  addSet: {
    minHeight: layout.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.xs,
  },
  strong: { fontWeight: '600' },
});
