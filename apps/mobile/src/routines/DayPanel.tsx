import type { Exercise } from '@compound/contracts';
import * as Haptics from 'expo-haptics';
import { memo, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type AccessibilityActionEvent,
} from 'react-native';
import Animated, { LayoutAnimationConfig, type AnimatedRef } from 'react-native-reanimated';
import Sortable from 'react-native-sortables';
import Svg, { Path } from 'react-native-svg';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { DashedAddTile } from '../components/DashedAddTile.tsx';
import { HoldMenu, type HoldAction } from '../components/HoldMenu.tsx';
import { useHoldToReorder } from '../components/holdToReorder.ts';
import { PressableScale } from '../components/PressableScale.tsx';
import { findExercise } from '../exercises/catalogue.ts';
import { slideLayout } from '../motion/layoutAnimations.ts';
import { layout, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { itemEntering, itemExiting, liftSettings } from './editorMotion.ts';
import {
  MAX_EXERCISES,
  NAME_MAX,
  TARGET_REPS,
  TARGET_SETS,
  type RoutineDay,
  type RoutineDayId,
  type RoutineEdit,
  type RoutineExercise,
  type RoutineExerciseId,
} from './routine.ts';
import { plural } from './routineRows.tsx';
import { TargetScrubber } from './TargetScrubber.tsx';

type DayPanelProps = {
  day: RoutineDay;
  number: number;
  total: number;
  width: number;
  active: boolean;
  scroll: AnimatedRef<Animated.ScrollView>;
  onMeasureHeight: (dayId: RoutineDayId, height: number) => void;
  onEdit: (edit: RoutineEdit) => void;
  onAddExercise: (dayId: RoutineDayId) => void;
  onSwapExercise: (dayId: RoutineDayId, rowId: RoutineExerciseId) => void;
  onOpenExercise: (exercise: Exercise) => void;
};

export const DayPanel = memo(function DayPanel({
  day,
  number,
  total,
  width,
  active,
  scroll,
  onMeasureHeight,
  onEdit,
  onAddExercise,
  onSwapExercise,
  onOpenExercise,
}: DayPanelProps) {
  const handleSwap = useCallback(
    (rowId: RoutineExerciseId) => onSwapExercise(day.id, rowId),
    [onSwapExercise, day.id],
  );

  return (
    <View
      style={[styles.day, { width }]}
      pointerEvents={active ? 'auto' : 'none'}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      onLayout={({ nativeEvent: { layout: box } }) => onMeasureHeight(day.id, box.height)}
    >
      <LayoutAnimationConfig skipEntering skipExiting={!active}>
        <DayTitle day={day} number={number} total={total} active={active} onEdit={onEdit} />
        <ExerciseList
          day={day}
          active={active}
          scroll={scroll}
          onEdit={onEdit}
          onSwap={handleSwap}
          onOpenExercise={onOpenExercise}
        />
        <Animated.View layout={slideLayout}>
          <DashedAddTile
            label="Add an exercise"
            disabled={day.exercises.length >= MAX_EXERCISES}
            onPress={() => onAddExercise(day.id)}
          />
        </Animated.View>
      </LayoutAnimationConfig>
    </View>
  );
});

function DayTitle({
  day,
  number,
  total,
  active,
  onEdit,
}: {
  day: RoutineDay;
  number: number;
  total: number;
  active: boolean;
  onEdit: (edit: RoutineEdit) => void;
}) {
  const { palette } = useAppearance();
  const [focused, setFocused] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!active) {
      input.current?.blur();
    }
  }, [active]);

  return (
    <View style={styles.dayTitle}>
      <View
        style={[
          styles.dayNameRow,
          { borderBottomColor: focused ? palette.accent : palette.separatorStrong },
        ]}
      >
        <TextInput
          ref={input}
          accessibilityLabel={`Day ${number} name`}
          editable={active}
          value={day.name}
          placeholder={`Day ${number}`}
          placeholderTextColor={palette.secondary}
          maxLength={NAME_MAX}
          returnKeyType="done"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChangeText={(name) => onEdit({ kind: 'day-name', dayId: day.id, name })}
          style={[type.title1, styles.dayName, { color: palette.label }]}
        />
        {focused ? null : (
          <Pressable
            accessible={false}
            hitSlop={space.md}
            onPress={() => input.current?.focus()}
            style={styles.pencil}
          >
            <Svg width={18} height={18} viewBox="0 0 24 24">
              <Path
                d="M4 20h4L19 9l-4-4L4 16z"
                fill="none"
                stroke={palette.secondary}
                strokeWidth={2}
                strokeLinejoin="round"
              />
            </Svg>
          </Pressable>
        )}
      </View>
      <Text
        style={[type.subheadline, styles.dayCount, { color: palette.secondary }]}
      >{`Day ${number} of ${total}`}</Text>
    </View>
  );
}

type ExerciseAction = 'move-up' | 'move-down' | 'swap' | 'remove';

const EXERCISE_MENU: HoldAction<'swap' | 'remove'>[] = [
  { id: 'swap', title: 'Swap exercise' },
  { id: 'remove', title: 'Remove', destructive: true },
];

/** VoiceOver's list for an exercise; the held menu leaves out the moves, because sliding the card moves it. */
function exerciseAccessibilityActions(
  position: number,
  count: number,
): HoldAction<ExerciseAction>[] {
  return [
    ...(position > 0 ? [{ id: 'move-up' as const, title: 'Move up' }] : []),
    ...(position < count - 1 ? [{ id: 'move-down' as const, title: 'Move down' }] : []),
    ...EXERCISE_MENU,
  ];
}

type ExerciseListProps = {
  day: RoutineDay;
  active: boolean;
  scroll: AnimatedRef<Animated.ScrollView>;
  onEdit: (edit: RoutineEdit) => void;
  onSwap: (rowId: RoutineExerciseId) => void;
  onOpenExercise: (exercise: Exercise) => void;
};

function ExerciseList({ day, active, scroll, onEdit, onSwap, onOpenExercise }: ExerciseListProps) {
  const reduceMotion = useReduceMotion();
  const [held, setHeld] = useState<RoutineExerciseId | null>(null);

  const reorder = useHoldToReorder({
    onMove: (key, to) => {
      const moving = day.exercises.find((exercise) => exercise.id === key);

      if (moving !== undefined) {
        onEdit({ kind: 'move-exercise', rowId: moving.id, to });
      }
    },
    onMenu: (key) => setHeld(day.exercises.find((exercise) => exercise.id === key)?.id ?? null),
  });

  return (
    <Sortable.Grid
      data={day.exercises}
      keyExtractor={(exercise) => exercise.id}
      columns={1}
      rowGap={10}
      customHandle
      sortEnabled={active}
      scrollableRef={scroll}
      itemEntering={itemEntering}
      itemExiting={itemExiting}
      {...liftSettings(reduceMotion)}
      {...reorder.sortable}
      renderItem={({ item, index }) => (
        <ExerciseCard
          exercise={item}
          position={index}
          count={day.exercises.length}
          menuOpen={active && held === item.id}
          onDismissMenu={() => {
            reorder.clearTapSuppression();
            setHeld(null);
          }}
          onTapStart={reorder.clearTapSuppression}
          canTap={reorder.canTap}
          onOpenExercise={onOpenExercise}
          onEdit={onEdit}
          onSwap={() => onSwap(item.id)}
        />
      )}
    />
  );
}

type ExerciseCardProps = {
  exercise: RoutineExercise;
  position: number;
  count: number;
  menuOpen: boolean;
  onDismissMenu: () => void;
  onTapStart: () => void;
  canTap: () => boolean;
  onOpenExercise: (exercise: Exercise) => void;
  onEdit: (edit: RoutineEdit) => void;
  onSwap: () => void;
};

function ExerciseCard({
  exercise,
  position,
  count,
  menuOpen,
  onDismissMenu,
  onTapStart,
  canTap,
  onOpenExercise,
  onEdit,
  onSwap,
}: ExerciseCardProps) {
  const { palette } = useAppearance();
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const entry = findExercise(exercise.exerciseId);
  const name = entry?.name ?? exercise.exerciseId;
  const label = `${name}, ${plural(exercise.sets, 'set')} of ${plural(exercise.reps, 'rep')}`;
  const actions = exerciseAccessibilityActions(position, count);
  const accessibilityActions = actions.map(({ id, title }) => ({ name: id, label: title }));

  const target = (change: Partial<Pick<RoutineExercise, 'sets' | 'reps'>>) =>
    onEdit({
      kind: 'target',
      rowId: exercise.id,
      sets: exercise.sets,
      reps: exercise.reps,
      ...change,
    });

  function act(action: ExerciseAction) {
    switch (action) {
      case 'move-up':
        onEdit({ kind: 'move-exercise', rowId: exercise.id, to: position - 1 });
        break;
      case 'move-down':
        onEdit({ kind: 'move-exercise', rowId: exercise.id, to: position + 1 });
        break;
      case 'swap':
        onSwap();
        break;
      case 'remove':
        onEdit({ kind: 'remove-exercise', rowId: exercise.id });
        break;
      default: {
        const _exhaustive: never = action;

        return _exhaustive;
      }
    }
  }

  function handleAccessibilityAction({ nativeEvent }: AccessibilityActionEvent) {
    const chosen = actions.find(({ id }) => id === nativeEvent.actionName);

    if (chosen !== undefined) {
      act(chosen.id);
    }
  }

  return (
    <View ref={anchor} style={[styles.card, { backgroundColor: palette.card }]}>
      <Sortable.Handle>
        {entry === undefined ? (
          <View
            accessible
            accessibilityLabel={label}
            accessibilityHint="Press and hold to move, swap or remove it."
            accessibilityActions={accessibilityActions}
            onAccessibilityAction={handleAccessibilityAction}
            style={styles.cardHead}
          >
            <Text
              numberOfLines={2}
              style={[type.body, styles.exerciseName, { color: palette.label }]}
            >
              {name}
            </Text>
          </View>
        ) : (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint="Opens exercise instructions. Press and hold to move, swap or remove it."
            accessibilityActions={accessibilityActions}
            onAccessibilityAction={handleAccessibilityAction}
            haptic="none"
            onPressIn={onTapStart}
            onPress={() => {
              if (menuOpen || !canTap()) {
                return;
              }

              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onOpenExercise(entry);
            }}
            style={styles.cardHead}
          >
            <Text
              numberOfLines={2}
              style={[type.body, styles.exerciseName, { color: palette.label }]}
            >
              {name}
            </Text>
          </PressableScale>
        )}
      </Sortable.Handle>
      <View style={styles.pickers}>
        <View style={styles.pickerRow}>
          <Text style={[type.footnote, styles.pickerLabel, { color: palette.secondary }]}>
            Sets
          </Text>
          <View style={styles.picker}>
            <TargetScrubber
              label={`${name} sets`}
              unit="set"
              value={exercise.sets}
              min={TARGET_SETS.min}
              max={TARGET_SETS.max}
              onChange={(sets) => target({ sets })}
            />
          </View>
        </View>
        <View style={styles.pickerRow}>
          <Text style={[type.footnote, styles.pickerLabel, { color: palette.secondary }]}>
            Reps
          </Text>
          <View style={styles.picker}>
            <TargetScrubber
              label={`${name} reps`}
              unit="rep"
              value={exercise.reps}
              min={TARGET_REPS.min}
              max={TARGET_REPS.max}
              onChange={(reps) => target({ reps })}
            />
          </View>
        </View>
      </View>
      <HoldMenu
        anchor={anchor}
        visible={menuOpen}
        actions={EXERCISE_MENU}
        onAction={act}
        onDismiss={onDismissMenu}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  day: { gap: 10, paddingHorizontal: layout.screenMargin, alignSelf: 'flex-start' },
  dayTitle: { marginHorizontal: 2, marginBottom: space.xs },
  dayNameRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderBottomWidth: 2 },
  dayName: {
    flex: 1,
    minHeight: layout.minTouch,
    paddingHorizontal: 0,
    paddingVertical: space.xxs,
  },
  pencil: { paddingLeft: space.xs },
  dayCount: { marginTop: space.xs },
  card: { borderRadius: 22, paddingVertical: 14, paddingLeft: space.lg, paddingRight: 14 },
  cardHead: { minHeight: layout.minTouch, justifyContent: 'center', marginBottom: space.sm },
  exerciseName: { fontWeight: '600' },
  pickers: { gap: space.sm },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pickerLabel: { minWidth: 34 },
  picker: { flex: 1, minWidth: 0 },
});
