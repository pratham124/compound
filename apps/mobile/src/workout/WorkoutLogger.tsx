import { useMemo } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ClayButton } from '../components/ClayButton.tsx';
import { DashedAddTile } from '../components/DashedAddTile.tsx';
import { layout, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { ExerciseCard } from './ExerciseCard.tsx';
import type { LastTimes } from './lastTime.ts';
import { closeGap } from './loggerMotion.ts';
import { findBestSets, type PersonalRecords } from './personalRecords.ts';
import { WorkoutBar } from './WorkoutBar.tsx';
import { useJumpToCard } from './useJumpToCard.ts';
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
  const bestSets = findBestSets(workout, records);
  const bestSetIds = `${[...bestSets.ticked].join(' ')}|${[...bestSets.unticked].join(' ')}`;
  // Every edit builds a new object, so keep the old one until a best set changes, or every memoised card redraws.
  const memoizedBestSets = useMemo(() => bestSets, [bestSetIds]);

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
          onFinish={onFinish}
          onRetry={onRetry}
        />
        <ScrollView
          ref={scrollRef}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.content}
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
              onEdit={onEdit}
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.xs,
    paddingBottom: space.lg,
    gap: layout.cardGap,
  },
  emptyCard: { borderRadius: radius.card, padding: layout.cardPadding, gap: space.xs },
  emptyAction: { marginTop: space.sm },
});
