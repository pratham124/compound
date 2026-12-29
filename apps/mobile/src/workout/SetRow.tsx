import * as Haptics from 'expo-haptics';
import { memo, useCallback, useState } from 'react';
import {
  AccessibilityInfo,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, {
  Easing,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type ExitAnimationsValues,
  type LayoutAnimation,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { PressableScale } from '../components/PressableScale.tsx';
import { layout, press, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { closeGap, ringFade, ROW_EXIT_MS, ROW_SLIDE_MS, upNextColour } from './loggerMotion.ts';
import { BestYetStar, STAR_SIZE } from './BestYetStar.tsx';
import { weightFieldSpoken } from './weightField.ts';
import { DELETE_WIDTH, pastDeletePoint, SwipeDelete } from './SwipeDelete.tsx';
import {
  shownWeight,
  validSet,
  type WeightUnit,
  type WorkoutExerciseId,
  type WorkoutSet,
  type WorkoutSetId,
} from './workout.ts';
import type { WorkoutEdit } from './workoutEdit.ts';

const CHECK_PATH = 'M5 12.5l4.5 4.5L19 7.5';
const DELETE_ACTION = [{ name: 'delete', label: 'Delete set' }];
const SWIPE_FROM_RIGHT = -20;
const SWIPE_FROM_LEFT = 10;

type TypingField = 'weight' | 'reps' | null;

type SetRowProps = {
  exerciseId: WorkoutExerciseId;
  set: WorkoutSet;
  index: number;
  upNext: boolean;
  /** The exercise is done with bodyweight, so the weight field is added weight. */
  bodyOnly: boolean;
  /** A ticked set that beats a PR: Best yet. */
  best: boolean;
  /** Ticking this set would make it Best yet. */
  bestIfTicked: boolean;
  /** Ticking this set completes the workout, so the progress bar's own haptic is the only one. */
  finishesWorkout: boolean;
  /** The numbers can be typed over while the set is ticked, for fixing a finished workout. */
  editableWhenTicked: boolean;
  unit: WeightUnit;
  disabled: boolean;
  onEdit: (edit: WorkoutEdit) => void;
  onRemove: (setId: WorkoutSetId) => void;
  onOpen: (setId: WorkoutSetId) => void;
  register: (setId: WorkoutSetId, methods: SwipeableMethods | null) => void;
};

export const SetRow = memo(function SetRow({
  exerciseId,
  set,
  index,
  upNext,
  bodyOnly,
  best,
  bestIfTicked,
  finishesWorkout,
  editableWhenTicked,
  unit,
  disabled,
  onEdit,
  onRemove,
  onOpen,
  register,
}: SetRowProps) {
  const { palette } = useAppearance();
  const { fontScale } = useWindowDimensions();
  const label = `Set ${index + 1}`;
  const wideText = fontScale >= layout.largerTextFrom;
  const target = { exerciseId, setId: set.id };
  const armed = useSharedValue(false);
  const rowWidth = useSharedValue(0);
  const openOffset = useSharedValue(0);
  const swipedAway = useSharedValue(false);
  const [typing, setTyping] = useState<TypingField>(null);
  const reduceMotion = useReducedMotion();
  const canType = !disabled && (editableWhenTicked || !set.done);
  const canCheck = !disabled && (set.done || validSet(set));
  const weight = shownWeight(set, unit);
  // Not an accessibilityValue: on Android, clearing the value (the set stops being up next) also clears the label.
  const spokenSet = best ? `${label}, best yet` : upNext ? `${label}, Up next` : label;
  const weightSpoken = weightFieldSpoken({ bodyOnly, unit: weight.unit, setLabel: label });
  const setId = set.id;
  const removeSet = useCallback(() => onRemove(setId), [onRemove, setId]);
  const openRow = useCallback(() => onOpen(setId), [onOpen, setId]);

  const registerRow = useCallback(
    (methods: SwipeableMethods | null) => register(setId, methods),
    [register, setId],
  );

  // The swipeable springs back to the Delete slot the moment the finger lifts, which clears `armed` before its JS callbacks run,
  // so whether a full swipe deletes is decided here, from where the finger let go.
  const release = usePanGesture({
    testID: `swipe-${set.id}`,
    enabled: !disabled,
    activeOffsetX: [SWIPE_FROM_RIGHT, SWIPE_FROM_LEFT],
    onDeactivate: (event) => {
      'worklet';

      const deletes =
        !event.canceled &&
        pastDeletePoint(Math.min(0, openOffset.get() + event.translationX), rowWidth.get());

      swipedAway.set(deletes);

      if (deletes) {
        scheduleOnRN(removeSet);
      }
    },
  });

  // A full swipe keeps the row travelling the way the finger pushed it; any other removal just fades.
  const leave = (values: ExitAnimationsValues): LayoutAnimation => {
    'worklet';
    const slide = swipedAway.get() && !reduceMotion ? -values.currentWidth : 0;

    return {
      initialValues: { opacity: 1, transform: [{ translateX: 0 }] },
      animations: {
        opacity: withTiming(0, { duration: ROW_EXIT_MS, easing: Easing.bezier(...press.easing) }),
        transform: [
          {
            translateX: withTiming(slide, {
              duration: ROW_SLIDE_MS,
              easing: Easing.bezier(...press.easing),
            }),
          },
        ],
      },
    };
  };

  function removeWithoutSwipe() {
    swipedAway.set(false);
    removeSet();
  }

  function deleteFromAccessibility(event: AccessibilityActionEvent) {
    if (event.nativeEvent.actionName === 'delete' && !disabled) {
      removeWithoutSwipe();
    }
  }

  function toggleDone() {
    if (!set.done && !finishesWorkout) {
      void (bestIfTicked
        ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
    }

    // Announced on the tick rather than when the star mounts, which also happens on reopening the logger.
    if (!set.done && bestIfTicked) {
      AccessibilityInfo.announceForAccessibility(`${label}, best yet`);
    }

    onEdit({ kind: 'done', target, done: !set.done });
  }

  function changeWeight(typed: string) {
    onEdit({ kind: 'weight', target, weight: typed, unit: weight.unit });
  }

  function changeReps(reps: string) {
    onEdit({ kind: 'reps', target, reps });
  }

  function renderDelete(_progress: SharedValue<number>, translation: SharedValue<number>) {
    return (
      <SwipeDelete
        translation={translation}
        armed={armed}
        rowWidth={rowWidth}
        onDelete={removeWithoutSwipe}
      />
    );
  }

  return (
    <Animated.View layout={closeGap} exiting={leave}>
      <GestureDetector gesture={release}>
        <View collapsable={false}>
          <ReanimatedSwipeable
            ref={registerRow}
            enabled={!disabled}
            simultaneousWith={release}
            rightThreshold={DELETE_WIDTH / 2}
            dragOffsetFromRight={SWIPE_FROM_RIGHT}
            dragOffsetFromLeft={SWIPE_FROM_LEFT}
            onSwipeableOpenStartDrag={openRow}
            onSwipeableWillOpen={() => openOffset.set(-DELETE_WIDTH)}
            onSwipeableWillClose={() => openOffset.set(0)}
            containerStyle={styles.swipeRow}
            childrenContainerStyle={{ backgroundColor: palette.card }}
            renderRightActions={renderDelete}
          >
            <View onLayout={(event) => rowWidth.set(event.nativeEvent.layout.width)}>
              <View style={[styles.tableRow, styles.set]}>
                <View
                  accessible
                  accessibilityLabel={spokenSet}
                  accessibilityActions={DELETE_ACTION}
                  onAccessibilityAction={deleteFromAccessibility}
                  style={[setColumn.normal, wideText ? setColumn.large : null, styles.setCell]}
                >
                  <Animated.Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      type.body,
                      styles.strong,
                      styles.setNumber,
                      upNextColour,
                      { color: upNext ? palette.accent : palette.label },
                    ]}
                  >
                    {index + 1}
                  </Animated.Text>
                  <BestYetStar shown={best} />
                </View>
                <View style={styles.flexColumn}>
                  <TextInput
                    accessibilityLabel={weightSpoken.label}
                    accessibilityHint={weightSpoken.hint}
                    editable={canType}
                    keyboardType="decimal-pad"
                    value={weight.weight}
                    placeholder="—"
                    placeholderTextColor={palette.secondary}
                    onFocus={() => setTyping('weight')}
                    onBlur={() => setTyping(null)}
                    onChangeText={changeWeight}
                    style={[
                      type.body,
                      styles.input,
                      { color: palette.label, backgroundColor: palette.bg },
                    ]}
                  />
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.focusRing,
                      ringFade,
                      { borderColor: palette.accent, opacity: typing === 'weight' ? 1 : 0 },
                    ]}
                  />
                </View>
                <View style={styles.flexColumn}>
                  <TextInput
                    accessibilityLabel={`${label} reps`}
                    editable={canType}
                    keyboardType="number-pad"
                    value={set.reps}
                    placeholder="0"
                    placeholderTextColor={palette.secondary}
                    onFocus={() => setTyping('reps')}
                    onBlur={() => setTyping(null)}
                    onChangeText={changeReps}
                    style={[
                      type.body,
                      styles.input,
                      { color: palette.label, backgroundColor: palette.bg },
                    ]}
                  />
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.focusRing,
                      ringFade,
                      { borderColor: palette.accent, opacity: typing === 'reps' ? 1 : 0 },
                    ]}
                  />
                </View>
                <PressableScale
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${label} done`}
                  accessibilityState={{ checked: set.done, disabled: !canCheck }}
                  disabled={!canCheck}
                  haptic="none"
                  onPress={toggleDone}
                  style={styles.checkTarget}
                >
                  <View
                    style={[
                      styles.checkCircle,
                      {
                        borderColor: set.done ? palette.accent : palette.separatorStrong,
                        backgroundColor: set.done ? palette.accent : 'transparent',
                      },
                    ]}
                  >
                    {set.done ? (
                      <Svg width={16} height={16} viewBox="0 0 24 24" accessible={false}>
                        <Path
                          d={CHECK_PATH}
                          fill="none"
                          stroke={palette.onAccent}
                          strokeWidth={3}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </Svg>
                    ) : null}
                  </View>
                </PressableScale>
              </View>
            </View>
          </ReanimatedSwipeable>
        </View>
      </GestureDetector>
    </Animated.View>
  );
});

const SET_STAR_GAP = 3;

/** The Set column, shared with the card's heading: room for a two-digit number and the star at each text size. */
export const setColumn = StyleSheet.create({
  normal: { width: 30 + SET_STAR_GAP + STAR_SIZE },
  large: { width: 48 + SET_STAR_GAP + STAR_SIZE },
});

const styles = StyleSheet.create({
  swipeRow: { borderRadius: radius.field },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  set: { minHeight: 52, paddingVertical: space.xs },
  setCell: { flexDirection: 'row', alignItems: 'center', gap: SET_STAR_GAP },
  setNumber: { flexShrink: 1 },
  strong: { fontWeight: '600' },
  flexColumn: { flex: 1, minWidth: 0 },
  input: {
    minHeight: layout.fieldHeight,
    paddingHorizontal: space.xs,
    paddingVertical: space.xs,
    borderRadius: radius.field,
    textAlign: 'center',
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  focusRing: { ...StyleSheet.absoluteFill, borderRadius: radius.field, borderWidth: 2 },
  checkTarget: {
    width: layout.minTouch,
    minHeight: layout.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircle: {
    width: 28,
    height: 28,
    borderWidth: 2,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
