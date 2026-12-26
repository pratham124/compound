import type { Exercise } from '@compound/contracts';
import * as Haptics from 'expo-haptics';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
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

import { DashedAddTile } from '../components/DashedAddTile.tsx';
import { HoldMenu, type HoldAction } from '../components/HoldMenu.tsx';
import { useHoldToReorder } from '../components/holdToReorder.ts';
import { PressableScale } from '../components/PressableScale.tsx';
import { isCustom } from '../exercises/customExercise.ts';
import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { slideLayout } from '../motion/layoutAnimations.ts';
import { plural } from '../text/plural.ts';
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
import { TargetScrubber } from './TargetScrubber.tsx';

const SCROLL_BAND_PX = 400;
const MIN_CARD_HEIGHT = 200;
const MAX_CARD_HEIGHT = 280;
const VIEWPORT_ESTIMATE = 450;
const OVERSCAN_PX = 50;
export const INITIAL_CARD_BATCH = 8;
export const HYDRATE_CARD_BATCH = 14;
const HYDRATE_IDLE_MS = 250;

/** Inclusive card index range whose scrubbers should mount as interactive ScrollViews for the current vertical scroll band. */
export function interactiveCardRange({
  scrollBand,
  cardCount,
  active,
}: {
  scrollBand: number;
  cardCount: number;
  active: boolean;
}): { start: number; end: number } | null {
  if (!active || cardCount <= 0) {
    return null;
  }

  const band = Math.max(0, scrollBand);
  const topY = Math.max(0, band * SCROLL_BAND_PX - OVERSCAN_PX);
  const bottomY = (band + 1) * SCROLL_BAND_PX + VIEWPORT_ESTIMATE + OVERSCAN_PX;

  return {
    start: Math.max(0, Math.floor(topY / MAX_CARD_HEIGHT)),
    end: Math.min(cardCount - 1, Math.floor(bottomY / MIN_CARD_HEIGHT)),
  };
}

/** Next card count for idle-tick hydration: grows by HYDRATE_CARD_BATCH per tick while active and not dragging. */
export function nextMountedCardCount({
  currentCount,
  cardCount,
  active,
  dragging,
}: {
  currentCount: number;
  cardCount: number;
  active: boolean;
  dragging: boolean;
}): number {
  if (!active || dragging || currentCount >= cardCount) {
    return Math.min(currentCount, cardCount);
  }

  return Math.min(cardCount, currentCount + HYDRATE_CARD_BATCH);
}

export const SCROLL_BAND_HEIGHT = SCROLL_BAND_PX;

type DayPanelProps = {
  day: RoutineDay;
  number: number;
  total: number;
  width: number;
  active: boolean;
  reduceMotion: boolean;
  scrollBand: number;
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
  reduceMotion,
  scrollBand,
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
          reduceMotion={reduceMotion}
          scrollBand={scrollBand}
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

const exerciseKey = (exercise: RoutineExercise) => exercise.id;

type ExerciseListProps = {
  day: RoutineDay;
  active: boolean;
  reduceMotion: boolean;
  scrollBand: number;
  scroll: AnimatedRef<Animated.ScrollView>;
  onEdit: (edit: RoutineEdit) => void;
  onSwap: (rowId: RoutineExerciseId) => void;
  onOpenExercise: (exercise: Exercise) => void;
};

function ExerciseList({
  day,
  active,
  reduceMotion,
  scrollBand,
  scroll,
  onEdit,
  onSwap,
  onOpenExercise,
}: ExerciseListProps) {
  const [held, setHeld] = useState<RoutineExerciseId | null>(null);
  const [dragging, setDragging] = useState(false);

  const reorder = useHoldToReorder({
    onMove: (key, to) => {
      const moving = day.exercises.find((exercise) => exercise.id === key);

      if (moving !== undefined) {
        onEdit({ kind: 'move-exercise', rowId: moving.id, to });
      }
    },
    onMenu: (key) => setHeld(day.exercises.find((exercise) => exercise.id === key)?.id ?? null),
    onDragActiveChange: setDragging,
  });

  const { clearTapSuppression, canTap, holding } = reorder;

  const handleDismissMenu = useCallback(() => {
    clearTapSuppression();
    setHeld(null);
  }, [clearTapSuppression]);

  const count = day.exercises.length;
  const interactiveRange = interactiveCardRange({ scrollBand, cardCount: count, active });
  const [mountedCount, setMountedCount] = useState(INITIAL_CARD_BATCH);
  const wasHydratedRef = useRef(count <= INITIAL_CARD_BATCH);

  if (mountedCount >= count) {
    wasHydratedRef.current = true;
  }

  const hydrated = wasHydratedRef.current;

  useEffect(() => {
    if (!active || dragging || hydrated) {
      return;
    }

    let cancelled = false;
    let raf2: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    // Wait two frames plus a short idle window so the current batch paints and stays responsive before the next batch mounts.
    const raf1 = requestAnimationFrame(() => {
      if (cancelled) {
        return;
      }

      raf2 = requestAnimationFrame(() => {
        if (cancelled) {
          return;
        }

        timer = setTimeout(() => {
          if (cancelled || holding.get()) {
            return;
          }

          setMountedCount((current) =>
            nextMountedCardCount({
              currentCount: current,
              cardCount: count,
              active: true,
              dragging: false,
            }),
          );
        }, HYDRATE_IDLE_MS);
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);

      if (raf2 !== null) {
        cancelAnimationFrame(raf2);
      }

      if (timer !== null) {
        clearTimeout(timer);
      }
    };
  }, [active, dragging, hydrated, mountedCount, count, holding]);

  const visibleCount = hydrated ? count : Math.min(count, mountedCount);

  const visibleExercises = useMemo(
    () => (visibleCount >= count ? day.exercises : day.exercises.slice(0, visibleCount)),
    [day.exercises, visibleCount, count],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: RoutineExercise; index: number }) => (
      <ExerciseCard
        exercise={item}
        position={index}
        count={count}
        reduceMotion={reduceMotion}
        interactive={
          interactiveRange !== null &&
          index >= interactiveRange.start &&
          index <= interactiveRange.end
        }
        menuOpen={active && held === item.id}
        onDismissMenu={handleDismissMenu}
        onTapStart={clearTapSuppression}
        canTap={canTap}
        onOpenExercise={onOpenExercise}
        onEdit={onEdit}
        onSwap={onSwap}
      />
    ),
    [
      count,
      active,
      held,
      reduceMotion,
      interactiveRange?.start,
      interactiveRange?.end,
      handleDismissMenu,
      clearTapSuppression,
      canTap,
      onOpenExercise,
      onEdit,
      onSwap,
    ],
  );

  return (
    <Sortable.Grid
      data={visibleExercises}
      keyExtractor={exerciseKey}
      columns={1}
      rowGap={10}
      customHandle
      sortEnabled={active}
      scrollableRef={scroll}
      itemEntering={hydrated ? itemEntering : null}
      itemExiting={itemExiting}
      {...liftSettings(reduceMotion)}
      {...reorder.sortable}
      renderItem={renderItem}
    />
  );
}

type ExerciseCardProps = {
  exercise: RoutineExercise;
  position: number;
  count: number;
  reduceMotion: boolean;
  interactive: boolean;
  menuOpen: boolean;
  onDismissMenu: () => void;
  onTapStart: () => void;
  canTap: () => boolean;
  onOpenExercise: (exercise: Exercise) => void;
  onEdit: (edit: RoutineEdit) => void;
  onSwap: (rowId: RoutineExerciseId) => void;
};

const ExerciseCard = memo(function ExerciseCard({
  exercise,
  position,
  count,
  reduceMotion,
  interactive,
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
  const catalogue = useCatalogue();
  const entry = catalogue.find(exercise.exerciseId);
  const name = catalogue.nameOf(exercise.exerciseId);

  const opens = isCustom({ id: exercise.exerciseId })
    ? 'Opens exercise details.'
    : 'Opens exercise instructions.';

  const label = `${name}, ${plural(exercise.sets, 'set')} of ${plural(exercise.reps, 'rep')}`;
  const actions = exerciseAccessibilityActions(position, count);
  const accessibilityActions = actions.map(({ id, title }) => ({ name: id, label: title }));

  const handleSetsChange = useCallback(
    (sets: number) => onEdit({ kind: 'target', rowId: exercise.id, sets, reps: exercise.reps }),
    [onEdit, exercise.id, exercise.reps],
  );

  const handleRepsChange = useCallback(
    (reps: number) => onEdit({ kind: 'target', rowId: exercise.id, sets: exercise.sets, reps }),
    [onEdit, exercise.id, exercise.sets],
  );

  function act(action: ExerciseAction) {
    switch (action) {
      case 'move-up':
        onEdit({ kind: 'move-exercise', rowId: exercise.id, to: position - 1 });
        break;
      case 'move-down':
        onEdit({ kind: 'move-exercise', rowId: exercise.id, to: position + 1 });
        break;
      case 'swap':
        onSwap(exercise.id);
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

  function handleOpenEntry() {
    if (entry === undefined || menuOpen || !canTap()) {
      return;
    }

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onOpenExercise(entry);
  }

  const titleText = (
    <Text numberOfLines={2} style={[type.body, styles.exerciseName, { color: palette.label }]}>
      {name}
    </Text>
  );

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
            {titleText}
          </View>
        ) : interactive ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={`${opens} Press and hold to move, swap or remove it.`}
            accessibilityActions={accessibilityActions}
            onAccessibilityAction={handleAccessibilityAction}
            haptic="none"
            onPressIn={onTapStart}
            onPress={handleOpenEntry}
            style={styles.cardHead}
          >
            {titleText}
          </PressableScale>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={`${opens} Press and hold to move, swap or remove it.`}
            accessibilityActions={accessibilityActions}
            onAccessibilityAction={handleAccessibilityAction}
            onPressIn={onTapStart}
            onPress={handleOpenEntry}
            style={styles.cardHead}
          >
            {titleText}
          </Pressable>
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
              interactive={interactive}
              reduceMotion={reduceMotion}
              onChange={handleSetsChange}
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
              interactive={interactive}
              reduceMotion={reduceMotion}
              onChange={handleRepsChange}
            />
          </View>
        </View>
      </View>
      {menuOpen ? (
        <HoldMenu
          anchor={anchor}
          visible
          actions={EXERCISE_MENU}
          onAction={act}
          onDismiss={onDismissMenu}
        />
      ) : null}
    </View>
  );
});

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
