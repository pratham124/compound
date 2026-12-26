import * as Haptics from 'expo-haptics';
import { useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import {
  ReduceMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { easeOut } from '../motion/curves.ts';
import { layout, press, space } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { BindingRings, RING_RISE, SheetStack, STACK_DEPTH } from './CalendarBinding.tsx';
import { MonthFlip, useMonthFlip } from './MonthFlip.tsx';
import {
  HEADER_TOP,
  MonthSheet,
  SHEET_BORDER,
  sheetSize,
  type StepDirection,
} from './MonthSheet.tsx';
import type { DayKey, GroupedWorkouts, Month } from './pastWorkouts.ts';

const pressTiming = {
  duration: press.durationMs,
  easing: easeOut,
  reduceMotion: ReduceMotion.Never,
};

type MonthCalendarProps = {
  month: Month;
  earliest: Month;
  latest: Month;
  /** Called once the flip to a month has landed. */
  onMonth: (month: Month) => void;
  /** The pill by a month's name. Null, like `byDay`, until the workouts have been read. */
  countOf: (month: Month) => string | null;
  byDay: GroupedWorkouts<DayKey> | null;
  today: DayKey;
  /** The day a month's sheet highlights. Asked for the sheets beside this one too, which show while a flip uncovers them. */
  selectedOn: (month: Month) => DayKey | null;
  onDay: (day: DayKey) => void;
};

/** The past workouts calendar: a desk calendar on rings, one month's sheet at a time, flipped by its arrows or a sideways swipe. */
export function MonthCalendar({
  month,
  earliest,
  latest,
  onMonth,
  countOf,
  byDay,
  today,
  selectedOn,
  onDay,
}: MonthCalendarProps) {
  const { palette } = useAppearance();
  const reduceMotion = useReduceMotion();
  const { fontScale } = useWindowDimensions();
  const size = useMemo(() => sheetSize(fontScale), [fontScale]);
  const previous = useSharedValue(0);
  const next = useSharedValue(0);
  const presses = useMemo(() => ({ previous, next }), [previous, next]);

  const flip = useMonthFlip({ month, earliest, latest, reduceMotion, onMonth });
  const { hasLanded } = flip;

  // Part way through a flip a tap can reach the month underneath.
  const pickDay = useCallback(
    (day: DayKey, alreadySelected: boolean) => {
      if (!hasLanded()) {
        return;
      }

      if (!alreadySelected) {
        void Haptics.selectionAsync();
      }

      onDay(day);
    },
    [hasLanded, onDay],
  );

  return (
    <View style={styles.pad}>
      <SheetStack />
      <View style={[styles.steps, { height: size.title }]}>
        <StepButton
          direction="previous"
          disabled={month <= earliest}
          pressed={previous}
          canPress={() => flip.canStep(-1)}
          onPress={() => flip.step(-1)}
        />
        <StepButton
          direction="next"
          disabled={month >= latest}
          pressed={next}
          canPress={() => flip.canStep(1)}
          onPress={() => flip.step(1)}
        />
      </View>
      <MonthFlip
        flip={flip}
        month={month}
        earliest={earliest}
        latest={latest}
        height={size.height}
        reduceMotion={reduceMotion}
      >
        {(page) => (
          <MonthSheet
            palette={palette}
            size={size}
            month={page}
            count={countOf(page)}
            byDay={byDay}
            today={today}
            selected={selectedOn(page)}
            onDay={pickDay}
            isFirst={page <= earliest}
            isLast={page >= latest}
            presses={presses}
            reduceMotion={reduceMotion}
          />
        )}
      </MonthFlip>
      <BindingRings />
    </View>
  );
}

type StepButtonProps = {
  direction: StepDirection;
  disabled: boolean;
  pressed: SharedValue<number>;
  canPress: () => boolean;
  onPress: () => void;
};

/** Lies over the arrow drawn on the sheet and stays put while sheets flip under it, so quick taps always land and a screen reader keeps its place. */
function StepButton({ direction, disabled, pressed, canPress, onPress }: StepButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={direction === 'previous' ? 'Previous month' : 'Next month'}
      accessibilityState={{ disabled }}
      // Not `disabled` itself: it only catches up once a flip lands, and tapping back before then has to work.
      onPressIn={() => {
        if (canPress()) {
          pressed.set(withTiming(1, pressTiming));
        }
      }}
      onPressOut={() => pressed.set(withTiming(0, pressTiming))}
      onPress={onPress}
      style={styles.step}
    />
  );
}

const styles = StyleSheet.create({
  // A turning sheet swings out over the day's workouts below.
  pad: { zIndex: 1, marginTop: RING_RISE, marginBottom: STACK_DEPTH },
  steps: {
    position: 'absolute',
    zIndex: 1,
    top: SHEET_BORDER + HEADER_TOP,
    right: SHEET_BORDER + space.sm,
    flexDirection: 'row',
    gap: space.xs,
  },
  step: { width: layout.minTouch, height: '100%' },
});
