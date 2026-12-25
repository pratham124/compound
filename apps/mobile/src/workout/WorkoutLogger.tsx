import { useCallback, useMemo, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { ClayButton } from '../components/ClayButton.tsx';
import { DashedAddTile } from '../components/DashedAddTile.tsx';
import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { layout, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { ExerciseCard } from './ExerciseCard.tsx';
import type { LastTimes } from './lastTime.ts';
import { closeGap } from './loggerMotion.ts';
import { findBestSets, type PersonalRecords } from './personalRecords.ts';
import { RestPill } from './RestPill.tsx';
import { WorkoutBar } from './WorkoutBar.tsx';
import { useJumpToCard } from './useJumpToCard.ts';
import { useLatest } from './useLatest.ts';
import { useRest } from './useRest.ts';
import { useSegmentCounts } from './useSegmentCounts.ts';
import { completedSets, type WeightUnit, type Workout, type WorkoutExerciseId } from './workout.ts';
import type { WorkoutEdit } from './workoutEdit.ts';
import { finalSet, totalSets, upNextSet } from './workoutProgress.ts';
import type { WorkoutRemoval } from './workoutRemoval.ts';

type LoggerProps = {
  workout: Workout;
  unit: WeightUnit;
  error: boolean;
  finishing: boolean;
  onEdit: (edit: WorkoutEdit) => void;
  onRemove: (removal: WorkoutRemoval) => void;
  onRetry: () => void;
  onFinish: () => void;
  onAddExercise: () => void;
  focus: WorkoutExerciseId | null;
  onFocusHandled: () => void;
  lastTimes: LastTimes;
  records: PersonalRecords;
};

export function WorkoutLogger({
  workout,
  unit,
  error,
  finishing,
  onEdit,
  onRemove,
  onRetry,
  onFinish,
  onAddExercise,
  focus,
  onFocusHandled,
  lastTimes,
  records,
}: LoggerProps) {
  const { palette } = useAppearance();

  const { scrollRef, flashTokenFor, onCardLaidOut } = useJumpToCard({
    cards: workout.exercises,
    focus,
    onFocusHandled,
  });

  const upNext = upNextSet(workout);
  const last = finalSet(workout);
  const segments = useSegmentCounts(workout);
  const empty = workout.exercises.length === 0;
  const bestSets = findBestSets(workout, records, useCatalogue());
  const bestSetIds = `${[...bestSets.ticked].join(' ')}|${[...bestSets.unticked].join(' ')}`;
  // Every edit builds a new object, so keep the old one until a best set changes, or every memoised card redraws.
  const memoizedBestSets = useMemo(() => bestSets, [bestSetIds]);

  const { rest, start: startRest, end: endRest, adjust: adjustRest } = useRest();
  const [restHeight, setRestHeight] = useState(0);
  const reduceMotion = useReduceMotion();

  // A ref, so the memoised cards don't all redraw when it changes.
  const latestLast = useLatest(last);

  const edit = useCallback(
    (change: WorkoutEdit) => {
      onEdit(change);

      if (change.kind !== 'done' || !change.done) {
        return;
      }

      if (change.target.setId === latestLast.current) {
        endRest();

        return;
      }

      // The rest timer sits behind the keyboard, and the ticked set's fields no longer take typing.
      Keyboard.dismiss();
      startRest();
    },
    [onEdit, startRest, endRest, latestLast],
  );

  // The room stays after a rest ends, or a logger scrolled to the bottom would jump down as the timer leaves.
  function keepRestRoom(event: LayoutChangeEvent) {
    const { height } = event.nativeEvent.layout;

    setRestHeight((room) => Math.max(room, height));
  }

  function finish() {
    endRest();
    onFinish();
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.fill}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <WorkoutBar
          startedAt={workout.startedAt}
          done={completedSets(workout)}
          total={totalSets(workout)}
          segments={segments}
          error={error}
          finishing={finishing}
          onFinish={finish}
          onRetry={onRetry}
        />
        <ScrollView
          ref={scrollRef}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            styles.content,
            restHeight === 0 ? null : { paddingBottom: ABOVE_TAB_BAR + restHeight + space.lg },
          ]}
        >
          {empty ? (
            <View style={[styles.emptyCard, { backgroundColor: palette.card }]}>
              <Text accessibilityRole="header" style={[type.title2, { color: palette.label }]}>
                No exercises yet
              </Text>
              <Text style={[type.subheadline, { color: palette.secondary }]}>
                Add one to start logging sets.
              </Text>
              <View style={styles.emptyAction}>
                <ClayButton
                  fit="pill"
                  label="Add exercise"
                  icon="plus"
                  disabled={finishing}
                  onPress={onAddExercise}
                />
              </View>
            </View>
          ) : null}
          {workout.exercises.map((exercise) => (
            <ExerciseCard
              key={exercise.id}
              exercise={exercise}
              lastTime={lastTimes.get(exercise.exerciseId)}
              flashToken={flashTokenFor(exercise.id)}
              onLaidOut={onCardLaidOut}
              upNext={
                upNext !== null && exercise.sets.some((set) => set.id === upNext) ? upNext : null
              }
              finalSet={last !== null && exercise.sets.some((set) => set.id === last) ? last : null}
              bestSets={memoizedBestSets}
              unit={unit}
              disabled={finishing}
              onEdit={edit}
              onRemove={onRemove}
            />
          ))}
          {empty ? null : (
            <Animated.View layout={closeGap}>
              <DashedAddTile label="Add exercise" disabled={finishing} onPress={onAddExercise} />
            </Animated.View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <View pointerEvents="box-none" onLayout={keepRestRoom} style={styles.rest}>
        {rest === null ? null : (
          <RestPill rest={rest} reduceMotion={reduceMotion} onAdjust={adjustRest} onEnd={endRest} />
        )}
      </View>
    </SafeAreaView>
  );
}

const ABOVE_TAB_BAR = layout.floatingAboveBottom - layout.tabBarHeight - layout.tabBarBottom;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  rest: {
    position: 'absolute',
    left: layout.screenMargin,
    right: layout.screenMargin,
    // On iOS the screen runs under the tab bar; on Android it stops above it.
    bottom: Platform.OS === 'ios' ? layout.floatingAboveBottom : ABOVE_TAB_BAR,
  },
  content: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.xs,
    paddingBottom: space.lg,
    gap: layout.cardGap,
  },
  emptyCard: { borderRadius: radius.card, padding: layout.cardPadding, gap: space.xs },
  emptyAction: { marginTop: space.sm },
});
