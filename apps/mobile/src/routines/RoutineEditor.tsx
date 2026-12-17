import type { Exercise } from '@compound/contracts';
import * as Haptics from 'expo-haptics';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  cubicBezier,
  Easing,
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  ReduceMotion,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight,
  useAnimatedRef,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Sortable from 'react-native-sortables';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { CircleButton, ClayButton, GLYPH } from '../components/ClayButton.tsx';
import { DashedAddTile } from '../components/DashedAddTile.tsx';
import { GlassButton } from '../components/GlassIconButton.tsx';
import { HoldMenu, type HoldAction } from '../components/HoldMenu.tsx';
import { useHoldToReorder } from '../components/holdToReorder.ts';
import { PressableScale } from '../components/PressableScale.tsx';
import {
  SHEET_BUTTON_SIZE,
  SheetBackButton,
  SheetButtonSpacer,
  SheetCloseButton,
} from '../components/SheetCloseButton.tsx';
import { ExerciseDetail } from '../exercises/ExerciseDetail.tsx';
import { findExercise } from '../exercises/catalogue.ts';
import { noticeMotion, slideLayout } from '../motion/layoutAnimations.ts';
import { layout, motion, press, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import {
  MAX_DAYS,
  MAX_EXERCISES,
  NAME_MAX,
  routineToSave,
  TARGET_REPS,
  TARGET_SETS,
  type Routine,
  type RoutineDay,
  type RoutineDayId,
  type RoutineEdit,
  type RoutineExercise,
  type RoutineExerciseId,
} from './routine.ts';
import { plural } from './routineRows.tsx';
import { TargetScrubber } from './TargetScrubber.tsx';

export type EditorStep = 'name' | 'days';

const easeOut = Easing.bezier(...press.easing);
const dayGlideEasing = Easing.bezier(0.23, 1, 0.32, 1);
const DAY_REDUCED_FADE_MS = 120;

const itemEntering = FadeIn.duration(motion.noticeMs)
  .easing(easeOut)
  .reduceMotion(ReduceMotion.Never);

const itemExiting = FadeOut.duration(150).easing(easeOut).reduceMotion(ReduceMotion.Never);

/** Critically damped iOS-style spring (ζ ≈ 1.00): fast initial launch, silky deceleration tail, zero bounce. */
export const DAY_GLIDE_SPRING = { damping: 33, stiffness: 320, mass: 0.85 } as const;

const dayReducedFade = { duration: DAY_REDUCED_FADE_MS, easing: dayGlideEasing };
const tabPressTiming = { duration: press.durationMs, easing: easeOut };

const tabTiming = {
  transitionDuration: press.durationMs,
  transitionTimingFunction: cubicBezier(...press.easing),
};

const tabColorTransition = { transitionProperty: 'color' as const };
const TAB_GAP = 6;
const TAB_SCROLL_INSET = 24;

export const DAY_TAB_PILL_TEST_ID = 'day-tab-pill';
export const DAY_TRACK_TEST_ID = 'day-track';

export type TabRect = { x: number; y: number; width: number; height: number };

/** True only when existing days changed relative order (a reorder), not when a day is appended or removed. */
function didExistingOrderChange(
  previous: readonly RoutineDayId[],
  next: readonly RoutineDayId[],
): boolean {
  const nextSet = new Set(next);
  const prevSet = new Set(previous);
  const prevCommon = previous.filter((id) => nextSet.has(id));
  const nextCommon = next.filter((id) => prevSet.has(id));

  return prevCommon.some((id, index) => id !== nextCommon[index]);
}

/**
 * Computes the active tab's rect inside the Sortable.Flex row. Inside Sortable.Flex's ItemCell, each tab's
 * own `onLayout` reports `(0, 0)` because the library positions cells with transforms, so when tabs report
 * zero origins we sum measured widths + gap in `days` order; otherwise (e.g. wrapped rows) we keep `(x, y)`.
 */
export function resolveTabRect(
  days: readonly Pick<RoutineDay, 'id'>[],
  selected: RoutineDayId,
  measured: ReadonlyMap<RoutineDayId, TabRect>,
): TabRect | null {
  const selectedRect = measured.get(selected);

  if (selectedRect === undefined || selectedRect.width <= 0 || selectedRect.height <= 0) {
    return null;
  }

  const hasLayoutCoords = days.some((candidate, index) => {
    const rect = measured.get(candidate.id);

    return index > 0 && rect !== undefined && (rect.x !== 0 || rect.y !== 0);
  });

  if (hasLayoutCoords) {
    return selectedRect;
  }

  let x = 0;

  for (const candidate of days) {
    if (candidate.id === selected) {
      return { x, y: selectedRect.y, width: selectedRect.width, height: selectedRect.height };
    }

    const rect = measured.get(candidate.id);

    if (rect === undefined) {
      return null;
    }

    x += rect.width + TAB_GAP;
  }

  return null;
}

/** Which side a step enters from and exits toward: in `new`, name is step 1 (left); in `edit`, days is root (left) and rename pushes from the right. */
export function stepSlideDirection(mode: 'new' | 'edit', step: EditorStep): 'left' | 'right' {
  const isRoot = mode === 'new' ? step === 'name' : step === 'days';

  return isRoot ? 'left' : 'right';
}

function stepMotion(mode: 'new' | 'edit', step: EditorStep, reduceMotion: boolean) {
  if (reduceMotion) {
    return {
      entering: FadeIn.duration(motion.editorStepMs).reduceMotion(ReduceMotion.Never),
      exiting: FadeOut.duration(motion.editorStepMs).reduceMotion(ReduceMotion.Never),
    };
  }

  const side = stepSlideDirection(mode, step);
  const entering = side === 'left' ? SlideInLeft : SlideInRight;
  const exiting = side === 'left' ? SlideOutLeft : SlideOutRight;

  return {
    entering: entering.duration(motion.editorStepMs).easing(easeOut),
    exiting: exiting.duration(motion.editorStepMs).easing(easeOut),
  };
}

function detailMotion(reduceMotion: boolean) {
  if (reduceMotion) {
    return {
      entering: FadeIn.duration(motion.editorStepMs).reduceMotion(ReduceMotion.Never),
      exiting: FadeOut.duration(motion.editorStepMs).reduceMotion(ReduceMotion.Never),
    };
  }

  return {
    entering: SlideInRight.duration(motion.editorStepMs).easing(easeOut),
    exiting: SlideOutRight.duration(motion.editorStepMs).easing(easeOut),
  };
}

type RoutineEditorProps = {
  /** `edit` is a saved routine opened from its page: an edit sheet with ✕ and Save, and the name step only for renaming. */
  mode: 'new' | 'edit';
  routine: Routine;
  step: EditorStep;
  day: RoutineDay;
  saving: boolean;
  failed: boolean;
  onStep: (step: EditorStep) => void;
  onDay: (dayId: RoutineDayId) => void;
  onEdit: (edit: RoutineEdit) => void;
  onAddDay: () => void;
  onAddExercise: (dayId: RoutineDayId) => void;
  onSwapExercise: (dayId: RoutineDayId, rowId: RoutineExerciseId) => void;
  onClose: () => void;
  onSave: () => void;
};

/** New routine in two steps: name it, then fill each day. */
export function RoutineEditor(props: RoutineEditorProps) {
  const reduceMotion = useReduceMotion();
  const [inspecting, setInspecting] = useState<Exercise | null>(null);
  const inspectedExercise = props.step === 'days' ? inspecting : null;

  useEffect(() => {
    if (inspectedExercise === null) {
      return;
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setInspecting(null);

      return true;
    });

    return () => {
      subscription.remove();
    };
  }, [inspectedExercise]);

  return (
    <View style={styles.fill}>
      <View
        style={styles.fill}
        importantForAccessibility={inspectedExercise !== null ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={inspectedExercise !== null}
        pointerEvents={inspectedExercise !== null ? 'none' : 'auto'}
      >
        <LayoutAnimationConfig skipEntering>
          <Animated.View
            key={props.step}
            {...stepMotion(props.mode, props.step, reduceMotion)}
            style={StyleSheet.absoluteFill}
          >
            {props.step === 'name' ? (
              <NameStep
                mode={props.mode}
                name={props.routine.name}
                onName={(name) => props.onEdit({ kind: 'name', name })}
                onNext={() => props.onStep('days')}
                onClose={props.onClose}
              />
            ) : (
              <DaysStep {...props} reduceMotion={reduceMotion} onOpenExercise={setInspecting} />
            )}
          </Animated.View>
        </LayoutAnimationConfig>
      </View>
      {inspectedExercise === null ? null : (
        <Animated.View {...detailMotion(reduceMotion)} style={StyleSheet.absoluteFill}>
          <ExerciseSheetView exercise={inspectedExercise} onBack={() => setInspecting(null)} />
        </Animated.View>
      )}
    </View>
  );
}

function ExerciseSheetView({ exercise, onBack }: { exercise: Exercise; onBack: () => void }) {
  const { palette } = useAppearance();

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[styles.fill, { backgroundColor: palette.bg }]}
    >
      <View style={styles.topBar}>
        <SheetBackButton label="Back" onPress={onBack} />
        <SheetButtonSpacer />
      </View>
      <ExerciseDetail exercise={exercise} compactTop />
    </SafeAreaView>
  );
}

function StepDots({ step }: { step: EditorStep }) {
  const { palette } = useAppearance();

  const dot = (on: boolean) => [
    styles.dot,
    on ? styles.dotOn : null,
    { backgroundColor: on ? palette.accent : palette.separatorStrong },
  ];

  return (
    <View
      accessible
      accessibilityLabel={`Step ${step === 'name' ? 1 : 2} of 2`}
      style={styles.dots}
    >
      <View style={dot(step === 'name')} />
      <View style={dot(step === 'days')} />
    </View>
  );
}

type NameStepProps = {
  mode: RoutineEditorProps['mode'];
  name: string;
  onName: (name: string) => void;
  onNext: () => void;
  onClose: () => void;
};

function NameStep({ mode, name, onName, onNext, onClose }: NameStepProps) {
  const { palette } = useAppearance();
  const ready = name.trim() !== '';

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[styles.fill, { backgroundColor: palette.card }]}
    >
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {mode === 'edit' ? (
          <View style={styles.topBar}>
            <SheetBackButton label="Back to the days" onPress={onNext} />
            <SheetButtonSpacer />
          </View>
        ) : (
          <View style={styles.topBar}>
            <SheetButtonSpacer />
            <StepDots step="name" />
            <SheetCloseButton onPress={onClose} />
          </View>
        )}
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text
            accessibilityRole="header"
            style={[type.largeTitle, styles.ask, { color: palette.label }]}
          >
            What do you want to call it?
          </Text>
          <TextInput
            accessibilityLabel="Routine name"
            value={name}
            maxLength={NAME_MAX}
            autoFocus
            returnKeyType="next"
            submitBehavior="submit"
            onChangeText={onName}
            onSubmitEditing={() => {
              if (ready) {
                onNext();
              }
            }}
            style={[
              type.largeTitle,
              styles.nameInput,
              { color: palette.label, borderBottomColor: palette.accent },
            ]}
          />
        </ScrollView>
        <View style={styles.footRow}>
          <ClayButton
            fit="round"
            label={mode === 'edit' ? 'Done' : 'Next'}
            icon={mode === 'edit' ? 'check' : 'arrow'}
            disabled={!ready}
            onPress={onNext}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type DaysStepProps = RoutineEditorProps & {
  reduceMotion: boolean;
  onOpenExercise: (exercise: Exercise) => void;
};

function DaysStep({
  mode,
  routine,
  day,
  saving,
  failed,
  reduceMotion,
  onStep,
  onDay,
  onEdit,
  onAddDay,
  onAddExercise,
  onSwapExercise,
  onOpenExercise,
  onClose,
  onSave,
}: DaysStepProps) {
  const { palette } = useAppearance();
  const windowWidth = useWindowDimensions().width;
  const [pageWidth, setPageWidth] = useState(windowWidth);

  const index = Math.max(
    0,
    routine.days.findIndex((candidate) => candidate.id === day.id),
  );

  const next = routine.days[index + 1];
  const savable = routineToSave(routine) !== null;
  const scroll = useAnimatedRef<Animated.ScrollView>();

  const trackX = useSharedValue(index === 0 ? 0 : -index * pageWidth);
  const trackOpacity = useSharedValue(1);
  const trackReadyRef = useRef(false);
  const prevWidthRef = useRef(pageWidth);
  const dayIds = routine.days.map((candidate) => candidate.id);
  const orderKey = dayIds.join(',');
  const prevDayIdsRef = useRef<RoutineDayId[]>(dayIds);
  const prevSelectedRef = useRef<RoutineDayId>(day.id);

  const panelHeightsRef = useRef<Map<RoutineDayId, number>>(new Map());
  const activeDayRef = useRef<RoutineDayId>(day.id);
  const mountedRef = useRef(true);
  const settlingHeightRef = useRef(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const viewportHeightRef = useRef<number | null>(null);

  activeDayRef.current = day.id;
  viewportHeightRef.current = viewportHeight;

  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const settleViewportHeight = useCallback((settledDayId: RoutineDayId) => {
    settlingHeightRef.current = false;

    if (!mountedRef.current || activeDayRef.current !== settledDayId) {
      return;
    }

    const nextHeight = panelHeightsRef.current.get(settledDayId);

    if (nextHeight !== undefined) {
      setViewportHeight(nextHeight);
    }
  }, []);

  useLayoutEffect(() => {
    const targetX = index === 0 ? 0 : -index * pageWidth;
    const widthChanged = prevWidthRef.current !== pageWidth;
    const reordered = didExistingOrderChange(prevDayIdsRef.current, dayIds);
    const previousDayId = prevSelectedRef.current;
    const dayChanged = previousDayId !== day.id;

    prevWidthRef.current = pageWidth;
    prevDayIdsRef.current = dayIds;
    prevSelectedRef.current = day.id;

    if (dayChanged) {
      const fromHeight = Math.max(
        viewportHeightRef.current ?? 0,
        panelHeightsRef.current.get(previousDayId) ?? 0,
      );

      const toHeight = panelHeightsRef.current.get(day.id);

      if (toHeight !== undefined) {
        if (!reduceMotion && !reordered && fromHeight > toHeight) {
          settlingHeightRef.current = true;
          setViewportHeight(fromHeight);
        } else {
          settlingHeightRef.current = false;
          setViewportHeight(toHeight);
        }
      } else {
        settlingHeightRef.current = false;
      }
    }

    if (!trackReadyRef.current || widthChanged || reordered) {
      trackReadyRef.current = true;
      settlingHeightRef.current = false;
      trackX.set(targetX);
      trackOpacity.set(1);

      return;
    }

    if (!dayChanged) {
      trackX.set(targetX);

      return;
    }

    if (reduceMotion) {
      settlingHeightRef.current = false;
      trackX.set(targetX);
      trackOpacity.set(0);
      trackOpacity.set(withTiming(1, dayReducedFade));

      return;
    }

    const targetDayId = day.id;
    const shouldSettleHeight = settlingHeightRef.current;

    trackOpacity.set(1);
    trackX.set(
      shouldSettleHeight
        ? withSpring(targetX, DAY_GLIDE_SPRING, (finished) => {
            'worklet';

            if (finished) {
              scheduleOnRN(settleViewportHeight, targetDayId);
            }
          })
        : withSpring(targetX, DAY_GLIDE_SPRING),
    );
  }, [
    index,
    pageWidth,
    orderKey,
    day.id,
    reduceMotion,
    trackX,
    trackOpacity,
    settleViewportHeight,
  ]);

  const recordPanelHeight = useCallback((dayId: RoutineDayId, height: number) => {
    if (height <= 0) {
      return;
    }

    const previous = panelHeightsRef.current.get(dayId);

    if (previous !== undefined && Math.abs(previous - height) < 0.5) {
      return;
    }

    panelHeightsRef.current.set(dayId, height);

    if (dayId === activeDayRef.current && !settlingHeightRef.current) {
      setViewportHeight(height);
    }
  }, []);

  const handleViewportLayout = useCallback(
    ({ nativeEvent: { layout: box } }: LayoutChangeEvent) => {
      if (box.width > 0 && Math.abs(box.width - pageWidth) > 0.5) {
        setPageWidth(box.width);
      }
    },
    [pageWidth],
  );

  const trackStyle = useAnimatedStyle(() => ({
    opacity: trackOpacity.get(),
    transform: [{ translateX: trackX.get() }],
  }));

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[styles.fill, { backgroundColor: palette.bg }]}
    >
      <View style={styles.topBar}>
        {mode === 'edit' ? (
          <>
            <SheetCloseButton onPress={onClose} />
            <RenameButton name={routine.name} onPress={() => onStep('name')} />
          </>
        ) : (
          <>
            <SheetBackButton label="Back to the name" onPress={() => onStep('name')} />
            <StepDots step="days" />
          </>
        )}
        <CircleButton
          label="Save"
          icon="check"
          busy={saving}
          disabled={!savable}
          onPress={onSave}
        />
      </View>
      <Animated.ScrollView
        ref={scroll}
        contentContainerStyle={styles.daysBody}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
      >
        <View style={styles.daysHeader}>
          {failed ? (
            <Animated.Text
              {...noticeMotion()}
              accessibilityRole="alert"
              style={[type.subheadline, styles.notice, { color: palette.danger }]}
            >
              Could not save the routine. Try again.
            </Animated.Text>
          ) : null}
          <Animated.View layout={slideLayout}>
            <DayTabs
              routine={routine}
              selected={day.id}
              reduceMotion={reduceMotion}
              onDay={onDay}
              onEdit={onEdit}
              onAddDay={onAddDay}
            />
          </Animated.View>
        </View>
        <View
          style={[
            styles.dayTrackViewport,
            viewportHeight === null ? null : { height: viewportHeight },
          ]}
          onLayout={handleViewportLayout}
        >
          <Animated.View
            testID={DAY_TRACK_TEST_ID}
            style={[styles.dayTrack, { width: pageWidth * routine.days.length }, trackStyle]}
          >
            {routine.days.map((candidate, candidateIndex) => (
              <DayPanel
                key={candidate.id}
                day={candidate}
                number={candidateIndex + 1}
                total={routine.days.length}
                width={pageWidth}
                active={candidate.id === day.id}
                scroll={scroll}
                onMeasureHeight={recordPanelHeight}
                onEdit={onEdit}
                onAddExercise={onAddExercise}
                onSwapExercise={onSwapExercise}
                onOpenExercise={onOpenExercise}
              />
            ))}
          </Animated.View>
        </View>
      </Animated.ScrollView>
      <View style={styles.foot}>
        {next === undefined ? (
          <ClayButton
            fit="block"
            label="Save routine"
            busy={saving}
            disabled={!savable}
            onPress={onSave}
          />
        ) : (
          <ClayButton
            fit="block"
            label={`Next: ${next.name.trim() || `Day ${index + 2}`}`}
            icon="arrow"
            iconSide="trailing"
            onPress={() => onDay(next.id)}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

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

const DayPanel = memo(function DayPanel({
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

/** Lift settings for a held item: a small rise and a deeper shadow, none of it under Reduce Motion. */
function liftSettings(reduceMotion: boolean) {
  return {
    activeItemScale: reduceMotion ? 1 : 1.03,
    activeItemShadowOpacity: reduceMotion ? 0 : 0.22,
    activationAnimationDuration: reduceMotion ? 0 : motion.noticeMs,
    dropAnimationDuration: reduceMotion ? motion.noticeMs : motion.editorStepMs,
    dragActivationDelay: 300,
    hapticsEnabled: false,
  };
}

/** The edit sheet's title: the routine's name with a pencil, opening the name step to rename it. */
function RenameButton({ name, onPress }: { name: string; onPress: () => void }) {
  const { palette } = useAppearance();

  return (
    <GlassButton
      fit="capsule"
      diameter={SHEET_BUTTON_SIZE}
      depth="edge"
      label="Rename routine"
      accessibilityValue={{ text: name }}
      onPress={onPress}
    >
      <Text numberOfLines={1} style={[type.body, styles.renameLabel, { color: palette.label }]}>
        {name.trim() || 'Untitled'}
      </Text>
      <Svg width={14} height={14} viewBox="0 0 24 24" accessible={false}>
        <Path
          d="M4 20h4L19 9l-4-4L4 16z"
          fill="none"
          stroke={palette.secondary}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      </Svg>
    </GlassButton>
  );
}

type DayAction = 'move-left' | 'move-right' | 'remove';

/** VoiceOver's list for a day; the held menu only offers Remove day, because sliding a tab moves it. */
function dayAccessibilityActions(position: number, count: number): HoldAction<DayAction>[] {
  return [
    ...(position > 0 ? [{ id: 'move-left' as const, title: 'Move left' }] : []),
    ...(position < count - 1 ? [{ id: 'move-right' as const, title: 'Move right' }] : []),
    ...dayMenu(count),
  ];
}

function dayMenu(count: number): HoldAction<'remove'>[] {
  return count > 1 ? [{ id: 'remove', title: 'Remove day', destructive: true }] : [];
}

function dayEdit(dayId: RoutineDayId, position: number, action: DayAction): RoutineEdit {
  switch (action) {
    case 'move-left':
      return { kind: 'move-day', dayId, to: position - 1 };
    case 'move-right':
      return { kind: 'move-day', dayId, to: position + 1 };
    case 'remove':
      return { kind: 'remove-day', dayId };
    default: {
      const _exhaustive: never = action;

      return _exhaustive;
    }
  }
}

type DayTabsProps = {
  routine: Routine;
  selected: RoutineDayId;
  reduceMotion: boolean;
  onDay: (dayId: RoutineDayId) => void;
  onEdit: (edit: RoutineEdit) => void;
  onAddDay: () => void;
};

function DayTabs({ routine, selected, reduceMotion, onDay, onEdit, onAddDay }: DayTabsProps) {
  const { palette } = useAppearance();
  const strip = useAnimatedRef<Animated.ScrollView>();
  const [held, setHeld] = useState<RoutineDayId | null>(null);
  const [measured, setMeasured] = useState<ReadonlyMap<RoutineDayId, TabRect>>(() => new Map());
  const full = routine.days.length >= MAX_DAYS;

  const pillX = useSharedValue(0);
  const pillY = useSharedValue(0);
  const pillW = useSharedValue(0);
  const pillH = useSharedValue(0);
  const pillOpacity = useSharedValue(0);
  const pillReady = useRef(false);
  const lastIdsRef = useRef<RoutineDayId[]>(routine.days.map((candidate) => candidate.id));
  const lastScrolledSelectedRef = useRef<RoutineDayId>(selected);

  const reorder = useHoldToReorder({
    onMove: (key, to) => {
      const moving = routine.days.find((candidate) => candidate.id === key);

      if (moving !== undefined) {
        onEdit({ kind: 'move-day', dayId: moving.id, to });
      }
    },
    onMenu: (key) =>
      setHeld(
        routine.days.find(
          (candidate) => candidate.id === key && dayMenu(routine.days.length).length > 0,
        )?.id ?? null,
      ),
  });

  const activeRect = resolveTabRect(routine.days, selected, measured);
  const pillMeasured = activeRect !== null;
  const rectX = activeRect?.x ?? null;
  const rectY = activeRect?.y ?? null;
  const rectW = activeRect?.width ?? null;
  const rectH = activeRect?.height ?? null;
  const dayIds = routine.days.map((candidate) => candidate.id);
  const orderKey = dayIds.join(',');

  useLayoutEffect(() => {
    if (rectX === null || rectY === null || rectW === null || rectH === null) {
      return;
    }

    const reordered = didExistingOrderChange(lastIdsRef.current, dayIds);

    lastIdsRef.current = dayIds;

    if (selected !== lastScrolledSelectedRef.current) {
      lastScrolledSelectedRef.current = selected;
      strip.current?.scrollTo({
        x: Math.max(0, rectX - TAB_SCROLL_INSET),
        animated: !reduceMotion,
      });
    }

    if (!pillReady.current || reduceMotion || reordered) {
      pillReady.current = true;
      pillX.set(rectX);
      pillY.set(rectY);
      pillW.set(rectW);
      pillH.set(rectH);
      pillOpacity.set(1);

      return;
    }

    pillX.set(withSpring(rectX, DAY_GLIDE_SPRING));
    pillY.set(withSpring(rectY, DAY_GLIDE_SPRING));
    pillW.set(withSpring(rectW, DAY_GLIDE_SPRING));
    pillH.set(withSpring(rectH, DAY_GLIDE_SPRING));
    pillOpacity.set(1);
  }, [
    rectX,
    rectY,
    rectW,
    rectH,
    orderKey,
    selected,
    reduceMotion,
    strip,
    pillX,
    pillY,
    pillW,
    pillH,
    pillOpacity,
  ]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: reorder.holding.get() ? 0 : pillOpacity.get(),
    width: pillW.get(),
    height: pillH.get(),
    transform: [{ translateX: pillX.get() }, { translateY: pillY.get() }],
  }));

  function recordMeasure(dayId: RoutineDayId, rect: TabRect) {
    setMeasured((current) => {
      const previous = current.get(dayId);

      if (
        previous !== undefined &&
        Math.abs(previous.x - rect.x) < 0.5 &&
        Math.abs(previous.y - rect.y) < 0.5 &&
        Math.abs(previous.width - rect.width) < 0.5 &&
        Math.abs(previous.height - rect.height) < 0.5
      ) {
        return current;
      }

      const nextMap = new Map(current);

      nextMap.set(dayId, rect);

      return nextMap;
    });
  }

  return (
    <Animated.ScrollView
      ref={strip}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.tabs, { backgroundColor: palette.card }]}
      contentContainerStyle={styles.tabsContent}
    >
      <View accessibilityRole="tablist" style={styles.tabRow}>
        <View style={styles.tabGroup}>
          <Animated.View
            pointerEvents="none"
            testID={DAY_TAB_PILL_TEST_ID}
            style={[styles.tabPill, { backgroundColor: palette.accentSoft }, pillStyle]}
          />
          <Sortable.Flex
            flexDirection="row"
            flexWrap="nowrap"
            gap={TAB_GAP}
            scrollableRef={strip}
            autoScrollDirection="horizontal"
            itemEntering={itemEntering}
            itemExiting={itemExiting}
            sortEnabled={routine.days.length > 1}
            {...liftSettings(reduceMotion)}
            {...reorder.sortable}
          >
            {routine.days.map((candidate, position) => (
              <DayTab
                key={candidate.id}
                day={candidate}
                position={position}
                count={routine.days.length}
                selected={candidate.id === selected}
                reduceMotion={reduceMotion}
                pillMeasured={pillMeasured}
                holding={reorder.holding}
                menuOpen={held === candidate.id}
                onDismissMenu={() => setHeld(null)}
                onMeasure={(rect) => recordMeasure(candidate.id, rect)}
                onDay={onDay}
                onEdit={onEdit}
              />
            ))}
          </Sortable.Flex>
        </View>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Add a day"
          accessibilityState={{ disabled: full }}
          disabled={full}
          onPress={onAddDay}
          style={styles.addTab}
        >
          <Svg width={18} height={18} viewBox="0 0 24 24" accessible={false}>
            <Path
              d={GLYPH.plus}
              fill="none"
              stroke={full ? palette.secondary : palette.accent}
              strokeWidth={2.4}
              strokeLinecap="round"
            />
          </Svg>
        </PressableScale>
      </View>
    </Animated.ScrollView>
  );
}

type DayTabProps = {
  day: RoutineDay;
  position: number;
  count: number;
  selected: boolean;
  reduceMotion: boolean;
  pillMeasured: boolean;
  holding: SharedValue<boolean>;
  menuOpen: boolean;
  onDismissMenu: () => void;
  onMeasure: (rect: TabRect) => void;
  onDay: (dayId: RoutineDayId) => void;
  onEdit: (edit: RoutineEdit) => void;
};

function DayTab({
  day,
  position,
  count,
  selected,
  reduceMotion,
  pillMeasured,
  holding,
  menuOpen,
  onDismissMenu,
  onMeasure,
  onDay,
  onEdit,
}: DayTabProps) {
  const { palette } = useAppearance();
  const pressProgress = useSharedValue(0);
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const actions = dayAccessibilityActions(position, count);
  const label = day.name.trim() || `Day ${position + 1}`;

  // Fallback fill shows before the sliding pill measures and while dragging a tab so the lifted chip keeps its tint.
  const tabStyle = useAnimatedStyle(() => {
    const progress = pressProgress.get();

    const backgroundColor =
      selected && (!pillMeasured || holding.get()) ? palette.accentSoft : 'transparent';

    if (reduceMotion) {
      return { backgroundColor, opacity: 1 - progress * (1 - press.reducedMotionOpacity) };
    }

    return { backgroundColor, transform: [{ scale: 1 - progress * (1 - press.scale) }] };
  });

  function handleLayout({ nativeEvent: { layout: box } }: LayoutChangeEvent) {
    onMeasure({ x: box.x, y: box.y, width: box.width, height: box.height });
  }

  return (
    <View ref={anchor} onLayout={handleLayout}>
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected }}
        accessibilityHint="Press and hold to move or remove this day."
        accessibilityActions={actions.map(({ id, title }) => ({ name: id, label: title }))}
        onAccessibilityAction={({ nativeEvent }: AccessibilityActionEvent) => {
          const chosen = actions.find(({ id }) => id === nativeEvent.actionName);

          if (chosen !== undefined) {
            onEdit(dayEdit(day.id, position, chosen.id));
          }
        }}
        onPressIn={() => {
          pressProgress.set(withTiming(1, tabPressTiming));
        }}
        onPressOut={() => {
          pressProgress.set(withTiming(0, tabPressTiming));
        }}
        onPress={() => {
          if (!selected) {
            void Haptics.selectionAsync();
          }

          onDay(day.id);
        }}
      >
        <Animated.View style={[styles.tab, tabStyle]}>
          <Animated.Text
            numberOfLines={1}
            style={[
              type.callout,
              styles.tabLabel,
              { color: selected ? palette.accent : palette.secondary },
              tabColorTransition,
              tabTiming,
            ]}
          >
            {label}
          </Animated.Text>
        </Animated.View>
      </Pressable>
      <HoldMenu
        anchor={anchor}
        visible={menuOpen}
        actions={dayMenu(count)}
        onAction={(action) => onEdit(dayEdit(day.id, position, action))}
        onDismiss={onDismissMenu}
      />
    </View>
  );
}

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
  fill: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
  dots: { flexDirection: 'row', gap: 6 },
  renameLabel: { flexShrink: 1, fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotOn: { width: 22 },
  body: { paddingHorizontal: layout.screenMargin, paddingBottom: space.xxl },
  daysBody: { paddingBottom: space.xxl },
  daysHeader: { paddingHorizontal: layout.screenMargin },
  ask: { marginTop: 30, marginBottom: 22 },
  nameInput: {
    borderBottomWidth: 2,
    paddingHorizontal: 2,
    paddingTop: space.xs,
    paddingBottom: space.sm,
  },
  footRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
  foot: { paddingHorizontal: layout.screenMargin, paddingTop: space.md, paddingBottom: space.sm },
  notice: { marginBottom: space.sm },
  tabs: { flexGrow: 0, borderRadius: radius.capsule, marginTop: space.xxs, marginBottom: 14 },
  tabsContent: { padding: space.xs, flexGrow: 1 },
  tabRow: { flexDirection: 'row', gap: TAB_GAP, flexGrow: 1 },
  tabGroup: { position: 'relative' },
  tabPill: { position: 'absolute', top: 0, left: 0, borderRadius: radius.capsule },
  tab: {
    flexGrow: 1,
    minHeight: layout.minTouch,
    minWidth: 64,
    paddingHorizontal: 14,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: { fontWeight: '600', maxWidth: 160 },
  addTab: {
    width: layout.minTouch,
    minHeight: layout.minTouch,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayTrackViewport: { overflow: 'hidden' },
  dayTrack: { flexDirection: 'row', alignItems: 'flex-start' },
  day: { gap: 10, paddingHorizontal: layout.screenMargin, alignSelf: 'flex-start' },
  dayTitle: { marginHorizontal: 2, marginBottom: space.xs },
  dayNameRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderBottomWidth: 2 },
  dayName: { flex: 1, paddingHorizontal: 0, paddingVertical: space.xxs },
  pencil: { paddingLeft: space.xs },
  dayCount: { marginTop: space.xs },
  card: { borderRadius: 22, paddingVertical: 14, paddingLeft: space.lg, paddingRight: 14 },
  cardHead: { minHeight: layout.minTouch, justifyContent: 'center', marginBottom: space.sm },
  exerciseName: { fontWeight: '600' },
  pickers: { gap: space.sm },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pickerLabel: { width: 34 },
  picker: { flex: 1, minWidth: 0 },
});
