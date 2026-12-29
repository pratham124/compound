import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CircleButton } from '../components/ClayButton.tsx';
import { DashedAddTile } from '../components/DashedAddTile.tsx';
import { chrome } from '../components/editorChrome.ts';
import { HoldToConfirmRow } from '../components/HoldToConfirmRow.tsx';
import { SheetCloseButton } from '../components/SheetCloseButton.tsx';
import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { noticeMotion, slideLayout } from '../motion/layoutAnimations.ts';
import { layout, motion, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { ExerciseCard } from './ExerciseCard.tsx';
import { closeGap } from './loggerMotion.ts';
import { firstIncompleteSet, type IncompleteSet } from './pastWorkoutEdit.ts';
import { clockText } from './pastWorkouts.ts';
import type { BestSets } from './personalRecords.ts';
import { useJumpToCard } from './useJumpToCard.ts';
import type { WeightUnit, Workout, WorkoutExerciseId } from './workout.ts';
import type { WorkoutEdit } from './workoutEdit.ts';
import type { WorkoutRemoval } from './workoutRemoval.ts';
import { workoutDateText } from './workoutSummary.ts';

/** Why the last Save or Delete didn't go through. */
export type EditRefusal = 'incomplete' | 'gone' | 'not-saved' | 'not-deleted';

// This workout is already in the records, so none of its sets can beat them.
const NO_BEST_SETS: BestSets = { ticked: new Set(), unticked: new Set() };

type EditWorkoutProps = {
  workout: Workout;
  unit: WeightUnit;
  dirty: boolean;
  busy: boolean;
  refusal: EditRefusal | null;
  onEdit: (edit: WorkoutEdit) => void;
  onRemove: (removal: WorkoutRemoval) => void;
  onAddExercise: () => void;
  focus: WorkoutExerciseId | null;
  onFocusHandled: () => void;
  onSave: () => void;
  onDelete: () => void;
  onClose: () => void;
};

/** A finished workout open for fixing: the logger's cards, without its clock, progress or rest timer. */
export function EditWorkout({
  workout,
  unit,
  dirty,
  busy,
  refusal,
  onEdit,
  onRemove,
  onAddExercise,
  focus,
  onFocusHandled,
  onSave,
  onDelete,
  onClose,
}: EditWorkoutProps) {
  const { palette } = useAppearance();
  const catalogue = useCatalogue();
  const [releasedEarly, setReleasedEarly] = useState(false);
  const notice = refusalText(refusal, firstIncompleteSet(workout), catalogue.nameOf);

  const { scrollRef, flashTokenFor, onCardLaidOut } = useJumpToCard({
    cards: workout.exercises,
    focus,
    onFocusHandled,
  });

  return (
    <SafeAreaView style={[chrome.fill, { backgroundColor: palette.bg }]}>
      <KeyboardAvoidingView
        style={chrome.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={chrome.topBar}>
          <SheetCloseButton onPress={onClose} />
          <Text
            accessibilityRole="header"
            style={[type.headline, styles.title, { color: palette.label }]}
          >
            Edit workout
          </Text>
          <CircleButton
            label="Save"
            icon="check"
            busy={busy}
            disabled={!dirty || refusal === 'gone'}
            onPress={onSave}
          />
        </View>
        {notice === null ? null : (
          <Animated.Text
            {...noticeMotion()}
            accessibilityRole="alert"
            style={[type.subheadline, styles.notice, { color: palette.danger }]}
          >
            {notice}
          </Animated.Text>
        )}
        <Animated.View layout={slideLayout} style={chrome.fill}>
          <ScrollView
            ref={scrollRef}
            contentInsetAdjustmentBehavior="automatic"
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.content}
            onTouchStart={() => setReleasedEarly(false)}
          >
            <Text style={[type.subheadline, styles.when, { color: palette.secondary }]}>
              {[
                workout.routineDay?.dayName,
                workoutDateText(workout.startedAt),
                clockText(new Date(workout.startedAt)),
              ]
                .filter((part) => part !== undefined)
                .join(', ')}
            </Text>
            {workout.exercises.map((exercise) => (
              <ExerciseCard
                key={exercise.id}
                exercise={exercise}
                lastTime={undefined}
                flashToken={flashTokenFor(exercise.id)}
                onLaidOut={onCardLaidOut}
                upNext={null}
                finalSet={null}
                bestSets={NO_BEST_SETS}
                editableWhenTicked
                unit={unit}
                disabled={busy}
                onEdit={onEdit}
                onRemove={onRemove}
              />
            ))}
            <Animated.View layout={closeGap}>
              <DashedAddTile label="Add exercise" disabled={busy} onPress={onAddExercise} />
            </Animated.View>
            <Animated.View layout={closeGap}>
              <View style={[styles.delete, { backgroundColor: palette.card }]}>
                <HoldToConfirmRow
                  label="Delete workout"
                  labelColor={palette.danger}
                  tint={palette.dangerTint}
                  durationMs={motion.holdToDeleteMs}
                  disabled={busy}
                  accessibilityHint="Double-tap and hold to delete this workout"
                  onPressStart={() => setReleasedEarly(false)}
                  onReleasedEarly={() => setReleasedEarly(true)}
                  onConfirm={onDelete}
                />
                <View style={styles.deleteNotes}>
                  {/* One line that changes, not an extra one: this is the end of the page, so a new line would open below the screen. */}
                  {releasedEarly ? (
                    <Animated.Text
                      entering={noticeMotion().entering}
                      accessibilityRole="alert"
                      style={[type.subheadline, { color: palette.danger }]}
                    >
                      Hold to delete this workout.
                    </Animated.Text>
                  ) : (
                    <Text style={[type.subheadline, { color: palette.secondary }]}>
                      Hold to delete.
                    </Text>
                  )}
                  <Text style={[type.footnote, { color: palette.secondary }]}>
                    Its sets also leave your records. This can't be undone.
                  </Text>
                </View>
              </View>
            </Animated.View>
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function refusalText(
  refusal: EditRefusal | null,
  incomplete: IncompleteSet | null,
  nameOf: (id: IncompleteSet['exerciseId']) => string,
) {
  switch (refusal) {
    case null:
      return null;
    case 'incomplete': {
      if (incomplete === null) {
        return null;
      }

      const set = `${nameOf(incomplete.exerciseId)}, set ${incomplete.number}`;

      return incomplete.problem === 'reps'
        ? `${set} needs its reps. Fill them in, or untick the set.`
        : `${set} has a weight that isn't a number. Fix it, or untick the set.`;
    }

    case 'gone':
      return "This workout was deleted, so it can't be saved.";
    case 'not-saved':
      return 'Could not save the workout. Try again.';
    case 'not-deleted':
      return 'Could not delete the workout. Try again.';
    default: {
      const _exhaustive: never = refusal;

      return _exhaustive;
    }
  }
}

const styles = StyleSheet.create({
  title: { flexShrink: 1, textAlign: 'center' },
  notice: { paddingHorizontal: layout.screenMargin, paddingBottom: space.sm },
  content: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.xs,
    paddingBottom: space.xxl,
    gap: layout.cardGap,
  },
  when: { textAlign: 'center' },
  delete: { marginTop: space.md, borderRadius: radius.card, padding: space.sm },
  deleteNotes: { paddingHorizontal: 10, paddingBottom: space.sm, gap: space.xxs },
});
