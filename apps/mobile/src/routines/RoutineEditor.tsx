import type { Exercise } from '@compound/contracts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BackHandler,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, {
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
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { CircleButton, ClayButton } from '../components/ClayButton.tsx';
import {
  SheetBackButton,
  SheetButtonSpacer,
  SheetCloseButton,
} from '../components/SheetCloseButton.tsx';
import { ExerciseDetail } from '../exercises/ExerciseDetail.tsx';
import { noticeMotion, slideLayout } from '../motion/layoutAnimations.ts';
import { layout, motion, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { DayPanel, SCROLL_BAND_HEIGHT } from './DayPanel.tsx';
import { DayTabs, didExistingOrderChange } from './DayTabs.tsx';
import { chrome } from './editorChrome.ts';
import { DAY_GLIDE_SPRING, easeOut } from './editorMotion.ts';
import { NameStep, RenameButton, StepDots } from './NameStep.tsx';
import {
  routineToSave,
  type Routine,
  type RoutineDay,
  type RoutineDayId,
  type RoutineEdit,
  type RoutineExerciseId,
} from './routine.ts';

export type EditorStep = 'name' | 'days';

const dayGlideEasing = Easing.bezier(0.23, 1, 0.32, 1);
const DAY_REDUCED_FADE_MS = 120;

const dayReducedFade = { duration: DAY_REDUCED_FADE_MS, easing: dayGlideEasing };

export const DAY_TRACK_TEST_ID = 'day-track';

/** Day indices mounted inside the horizontal track: the active day, its immediate neighbours, and a departing day mid-glide. */
export function mountedDayIndices({
  dayCount,
  activeIndex,
  previousIndex,
}: {
  dayCount: number;
  activeIndex: number;
  previousIndex: number | null;
}): ReadonlySet<number> {
  const mounted = new Set<number>();

  for (const candidate of [activeIndex - 1, activeIndex, activeIndex + 1, previousIndex]) {
    if (candidate !== null && candidate >= 0 && candidate < dayCount) {
      mounted.add(candidate);
    }
  }

  return mounted;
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
    <View style={chrome.fill}>
      <View
        style={chrome.fill}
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
      style={[chrome.fill, { backgroundColor: palette.bg }]}
    >
      <View style={chrome.topBar}>
        <SheetBackButton label="Back" onPress={onBack} />
        <SheetButtonSpacer />
      </View>
      <ExerciseDetail exercise={exercise} compactTop />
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
  const [glidingFromId, setGlidingFromId] = useState<RoutineDayId | null>(null);
  const [scrollBand, setScrollBand] = useState(0);
  const scrollBandRef = useRef(0);
  const viewportHeightRef = useRef<number | null>(null);

  activeDayRef.current = day.id;
  viewportHeightRef.current = viewportHeight;

  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const settleGlide = useCallback((settledDayId: RoutineDayId) => {
    settlingHeightRef.current = false;

    if (!mountedRef.current) {
      return;
    }

    setGlidingFromId(null);

    if (activeDayRef.current !== settledDayId) {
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
    const prevIndex = prevDayIdsRef.current.indexOf(previousDayId);
    const dayChanged = previousDayId !== day.id;

    prevWidthRef.current = pageWidth;
    prevDayIdsRef.current = dayIds;
    prevSelectedRef.current = day.id;

    let keepDepartingDay = false;

    if (dayChanged) {
      const fromHeight = Math.max(
        viewportHeightRef.current ?? 0,
        panelHeightsRef.current.get(previousDayId) ?? 0,
      );

      const toHeight = panelHeightsRef.current.get(day.id);
      const willGlide = trackReadyRef.current && !widthChanged && !reordered && !reduceMotion;

      keepDepartingDay = willGlide && prevIndex !== -1 && Math.abs(index - prevIndex) > 1;
      setGlidingFromId(keepDepartingDay ? previousDayId : null);

      if (toHeight !== undefined) {
        if (willGlide && fromHeight > toHeight) {
          settlingHeightRef.current = true;
          setViewportHeight(fromHeight);
        } else {
          settlingHeightRef.current = false;
          setViewportHeight(toHeight);
        }
      } else if (willGlide && fromHeight > 0) {
        settlingHeightRef.current = true;
        setViewportHeight(fromHeight);
      } else {
        settlingHeightRef.current = false;
      }
    }

    if (!trackReadyRef.current || widthChanged || reordered) {
      trackReadyRef.current = true;
      settlingHeightRef.current = false;
      setGlidingFromId(null);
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
      setGlidingFromId(null);
      trackX.set(targetX);
      trackOpacity.set(0);
      trackOpacity.set(withTiming(1, dayReducedFade));

      return;
    }

    const targetDayId = day.id;
    const needsGlideCallback = settlingHeightRef.current || keepDepartingDay;

    trackOpacity.set(1);
    trackX.set(
      needsGlideCallback
        ? withSpring(targetX, DAY_GLIDE_SPRING, (finished) => {
            'worklet';

            if (finished) {
              scheduleOnRN(settleGlide, targetDayId);
            }
          })
        : withSpring(targetX, DAY_GLIDE_SPRING),
    );
  }, [index, pageWidth, orderKey, day.id, reduceMotion, trackX, trackOpacity, settleGlide]);

  const recordPanelHeight = useCallback((dayId: RoutineDayId, height: number) => {
    if (height <= 0) {
      return;
    }

    const previous = panelHeightsRef.current.get(dayId);

    if (previous !== undefined && Math.abs(previous - height) < 0.5) {
      return;
    }

    panelHeightsRef.current.set(dayId, height);

    if (dayId === activeDayRef.current) {
      if (!settlingHeightRef.current || height > (viewportHeightRef.current ?? 0)) {
        setViewportHeight(height);
      }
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

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nextBand = Math.floor(
      Math.max(0, event.nativeEvent.contentOffset.y) / SCROLL_BAND_HEIGHT,
    );

    if (nextBand !== scrollBandRef.current) {
      scrollBandRef.current = nextBand;
      setScrollBand(nextBand);
    }
  }, []);

  const trackStyle = useAnimatedStyle(() => ({
    opacity: trackOpacity.get(),
    transform: [{ translateX: trackX.get() }],
  }));

  const glidingFromIndex =
    glidingFromId === null
      ? null
      : routine.days.findIndex((candidate) => candidate.id === glidingFromId);

  const mountedIndices = mountedDayIndices({
    dayCount: routine.days.length,
    activeIndex: index,
    previousIndex: glidingFromIndex === -1 ? null : glidingFromIndex,
  });

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[chrome.fill, { backgroundColor: palette.bg }]}
    >
      <View style={chrome.topBar}>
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
        scrollEventThrottle={100}
        onScroll={handleScroll}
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
            {routine.days.map((candidate, candidateIndex) =>
              mountedIndices.has(candidateIndex) ? (
                <DayPanel
                  key={candidate.id}
                  day={candidate}
                  number={candidateIndex + 1}
                  total={routine.days.length}
                  width={pageWidth}
                  active={candidate.id === day.id}
                  reduceMotion={reduceMotion}
                  scrollBand={candidate.id === day.id ? scrollBand : 0}
                  scroll={scroll}
                  onMeasureHeight={recordPanelHeight}
                  onEdit={onEdit}
                  onAddExercise={onAddExercise}
                  onSwapExercise={onSwapExercise}
                  onOpenExercise={onOpenExercise}
                />
              ) : (
                <View key={candidate.id} style={{ width: pageWidth }} />
              ),
            )}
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

const styles = StyleSheet.create({
  daysBody: { paddingBottom: space.xxl },
  daysHeader: { paddingHorizontal: layout.screenMargin },
  notice: { marginBottom: space.sm },
  dayTrackViewport: { overflow: 'hidden' },
  dayTrack: { flexDirection: 'row', alignItems: 'flex-start' },
  foot: { paddingHorizontal: layout.screenMargin, paddingTop: space.md, paddingBottom: space.sm },
});
