import * as Haptics from 'expo-haptics';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cubicBezier, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { plural } from '../text/plural.ts';
import {
  layout,
  numberVariant,
  press,
  radius,
  space,
  titleFit,
  type,
  type Palette,
} from '../theme/tokens.ts';
import {
  monthTitle,
  monthWeeks,
  startOfDay,
  WEEKDAY_LETTERS,
  WEEKS_SHOWN,
  type CalendarDay,
  type DayKey,
  type GroupedWorkouts,
  type Month,
} from './pastWorkouts.ts';

/** Seven columns can't reflow, so the numbers stop growing here and the day cells grow with them. */
const MAX_NUMBER_SCALE = 1.4;
const RING = 32;
const DOT = 6;
const DOT_GAP = 5;
const CELL_PADDING = 4;
const PILL_PADDING = 3;
const STEP_CIRCLE = 32;

/** The line around a sheet, outside everything `sheetSize` adds up. */
export const SHEET_BORDER = 1;

/** Space above the month for the holes the rings go through. */
export const HEADER_TOP = space.md;

/** Small targets move less than a point at the usual press scale, too little to feel. */
const PRESSED_SCALE = 0.93;

const STEP_PRESSED_SCALE = 0.92;

const dayAndMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });

/** The sizes of a sheet's parts at a text size. Fixed rather than measured, so every month's sheet covers the one under it exactly. */
export function sheetSize(fontScale: number) {
  const lines = fontScale >= layout.largerTextFrom ? 2 : 1;
  const numberScale = Math.min(Math.max(fontScale, 1), MAX_NUMBER_SCALE);
  const ring = Math.round(RING * numberScale);
  const cell = CELL_PADDING + ring + DOT_GAP + DOT + CELL_PADDING;

  const title = Math.max(layout.minTouch, Math.ceil(type.headline.lineHeight * fontScale * lines));

  // Beside the month until the text is larger, then on a row of its own, kept while the count isn't known.
  const count =
    lines === 1 ? 0 : Math.ceil(type.caption.lineHeight * fontScale) + PILL_PADDING * 2 + space.sm;

  const letters = Math.ceil(type.caption.lineHeight * numberScale) + space.sm;

  return {
    lines,
    ring,
    cell,
    title,
    count,
    letters,
    height: SHEET_BORDER * 2 + HEADER_TOP + title + count + letters + cell * WEEKS_SHOWN + space.sm,
  };
}

export type SheetSize = ReturnType<typeof sheetSize>;

export type StepDirection = 'previous' | 'next';

/** How far each arrow is pressed, 0 to 1. The arrows are drawn on the sheets but pressed through `MonthCalendar`'s buttons. */
export type StepPresses = Record<StepDirection, SharedValue<number>>;

/** Worked out once for the calendar and passed down, because a hook in each day would add a listener for every one mounted. */
type SheetLook = { palette: Palette; size: SheetSize; reduceMotion: boolean };

type MonthSheetProps = SheetLook & {
  month: Month;
  /** Null, like `byDay`, until the workouts have been read. */
  count: string | null;
  byDay: GroupedWorkouts<DayKey> | null;
  today: DayKey;
  selected: DayKey | null;
  onDay: (day: DayKey) => void;
  isFirst: boolean;
  isLast: boolean;
  presses: StepPresses;
};

/** What one month's sheet shows (the mockup's `monthCal`): its name, its workout count in a pill, and a dot on each day that has a workout. */
export const MonthSheet = memo(function MonthSheet({
  palette,
  size,
  month,
  count,
  byDay,
  today,
  selected,
  onDay,
  isFirst,
  isLast,
  presses,
  reduceMotion,
}: MonthSheetProps) {
  const beside = size.lines === 1;

  const pill =
    count === null ? null : (
      <View testID="month-count" style={[styles.pill, { backgroundColor: palette.accentSoft }]}>
        <Text
          numberOfLines={1}
          style={[type.caption, styles.pillText, styles.number, { color: palette.accent }]}
        >
          {count}
        </Text>
      </View>
    );

  return (
    <View style={styles.sheet}>
      <View style={[styles.header, { height: size.title }]}>
        <View style={styles.heading}>
          <Text
            accessibilityRole="header"
            numberOfLines={size.lines}
            adjustsFontSizeToFit
            minimumFontScale={titleFit.minimumFontScale}
            style={[type.headline, styles.title, { color: palette.label }]}
          >
            {monthTitle(month)}
          </Text>
          {beside ? pill : null}
        </View>
        <StepArrow
          direction="previous"
          disabled={isFirst}
          pressed={presses.previous}
          palette={palette}
          reduceMotion={reduceMotion}
        />
        <StepArrow
          direction="next"
          disabled={isLast}
          pressed={presses.next}
          palette={palette}
          reduceMotion={reduceMotion}
        />
      </View>
      {beside ? null : <View style={[styles.count, { height: size.count }]}>{pill}</View>}
      <View
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={[
          styles.week,
          styles.letters,
          { height: size.letters, borderBottomColor: palette.separator },
        ]}
      >
        {WEEKDAY_LETTERS.map((letter, index) => (
          <Text
            key={index}
            maxFontSizeMultiplier={MAX_NUMBER_SCALE}
            style={[type.caption, styles.letter, { color: palette.secondary }]}
          >
            {letter}
          </Text>
        ))}
      </View>
      {monthWeeks(month).map((week, index) => (
        // The row holds the height: `flex: 1` cells give their row none, and a week with only pressable days closes up.
        <View key={index} testID={`week-${index}`} style={[styles.week, { height: size.cell }]}>
          {week.map((day, weekday) =>
            day.inMonth ? (
              <DayCell
                key={weekday}
                palette={palette}
                size={size}
                reduceMotion={reduceMotion}
                day={day}
                workouts={byDay === null ? null : (byDay.get(day.key)?.length ?? 0)}
                today={today}
                selected={day.key === selected}
                onDay={onDay}
              />
            ) : (
              <OutsideDay key={weekday} palette={palette} size={size} day={day} />
            ),
          )}
        </View>
      ))}
    </View>
  );
});

type StepArrowProps = {
  direction: StepDirection;
  disabled: boolean;
  pressed: SharedValue<number>;
  palette: Palette;
  reduceMotion: boolean;
};

function StepArrow({ direction, disabled, pressed, palette, reduceMotion }: StepArrowProps) {
  const feedback = useAnimatedStyle(() =>
    reduceMotion
      ? { opacity: 1 - (1 - press.reducedMotionOpacity) * pressed.get(), transform: [{ scale: 1 }] }
      : { opacity: 1, transform: [{ scale: 1 - (1 - STEP_PRESSED_SCALE) * pressed.get() }] },
  );

  return (
    <Animated.View style={[styles.step, feedback]}>
      <View
        style={[styles.stepCircle, { backgroundColor: palette.bg, borderColor: palette.separator }]}
      >
        <Svg
          width={18}
          height={18}
          viewBox="0 0 24 24"
          accessible={false}
          opacity={disabled ? 0.35 : 1}
        >
          <Path
            d={direction === 'previous' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}
            fill="none"
            stroke={palette.accent}
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </View>
    </Animated.View>
  );
}

type OutsideDayProps = Pick<SheetLook, 'palette' | 'size'> & { day: CalendarDay };

/** A day of the month before or after, only there to fill the grid out. */
function OutsideDay({ palette, size, day }: OutsideDayProps) {
  return (
    <View
      testID="outside-day"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.cell}
    >
      <View style={[styles.ring, { width: size.ring, height: size.ring }]}>
        <Text
          maxFontSizeMultiplier={MAX_NUMBER_SCALE}
          style={[type.body, styles.number, { color: palette.outsideDay }]}
        >
          {day.date}
        </Text>
      </View>
      <View style={styles.dot} />
    </View>
  );
}

type DayCellProps = SheetLook & {
  day: CalendarDay;
  /** Null while it isn't known, so the day claims nothing. */
  workouts: number | null;
  today: DayKey;
  selected: boolean;
  onDay: (day: DayKey) => void;
};

function dayLabel({ day, workouts, today }: Pick<DayCellProps, 'day' | 'workouts' | 'today'>) {
  const parts = [dayAndMonth.format(startOfDay(day.key))];

  if (day.key === today) {
    parts.push('today');
  }

  if (day.key > today) {
    parts.push('still to come');
  } else if (workouts !== null) {
    parts.push(workouts === 0 ? 'no workout' : plural(workouts, 'workout'));
  }

  return parts.join(', ');
}

function DayCell({
  palette,
  size,
  reduceMotion,
  day,
  workouts,
  today,
  selected,
  onDay,
}: DayCellProps) {
  const isToday = day.key === today;
  const label = dayLabel({ day, workouts, today });

  if (workouts === null || day.key > today) {
    return (
      <View accessible accessibilityLabel={label} style={styles.cell}>
        <DayFace
          palette={palette}
          size={size}
          day={day}
          mark={isToday ? 'today' : 'none'}
          hasWorkout={false}
          color={palette.secondary}
        />
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={() => {
        if (!selected) {
          void Haptics.selectionAsync();
        }

        onDay(day.key);
      }}
      style={styles.target}
    >
      {({ pressed }) => (
        <Animated.View style={[styles.cell, pressFeedback, dayPress(pressed, reduceMotion)]}>
          <DayFace
            palette={palette}
            size={size}
            day={day}
            mark={selected ? 'selected' : isToday ? 'today' : 'none'}
            hasWorkout={workouts > 0}
            color={palette.label}
          />
        </Animated.View>
      )}
    </Pressable>
  );
}

const pressFeedback = {
  transitionDuration: press.durationMs,
  transitionTimingFunction: cubicBezier(...press.easing),
} as const;

function dayPress(pressed: boolean, reduceMotion: boolean) {
  return reduceMotion
    ? {
        opacity: pressed ? press.reducedMotionOpacity : 1,
        transitionProperty: 'opacity' as const,
      }
    : {
        transform: [{ scale: pressed ? PRESSED_SCALE : 1 }],
        transitionProperty: 'transform' as const,
      };
}

/** One accent treatment at a time: a selected today is filled like any selected day, not ringed as well. */
type DayMark = 'none' | 'today' | 'selected';

function markStyles(mark: DayMark, palette: Palette) {
  switch (mark) {
    case 'none':
      return null;
    case 'today':
      return {
        circle: { borderWidth: 1.5, borderColor: palette.accent },
        number: { color: palette.accent, fontWeight: '700' as const },
      };
    case 'selected':
      return {
        circle: { backgroundColor: palette.accent },
        number: { color: palette.onAccent, fontWeight: '700' as const },
      };
    default: {
      const _exhaustive: never = mark;

      return _exhaustive;
    }
  }
}

type DayFaceProps = Pick<SheetLook, 'palette' | 'size'> & {
  day: CalendarDay;
  mark: DayMark;
  hasWorkout: boolean;
  /** The number's colour on an unmarked day. */
  color: string;
};

function DayFace({ palette, size, day, mark, hasWorkout, color }: DayFaceProps) {
  const marked = markStyles(mark, palette);

  return (
    <>
      <View
        testID={`circle-${day.key}`}
        style={[styles.ring, { width: size.ring, height: size.ring }, marked?.circle]}
      >
        <Text
          maxFontSizeMultiplier={MAX_NUMBER_SCALE}
          style={[type.body, styles.number, { color }, marked?.number]}
        >
          {day.date}
        </Text>
      </View>
      <View
        testID={hasWorkout ? `dot-${day.key}` : undefined}
        style={[styles.dot, hasWorkout ? { backgroundColor: palette.accent } : null]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingTop: HEADER_TOP, paddingHorizontal: space.sm, paddingBottom: space.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.sm },
  heading: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { flexShrink: 1 },
  pill: {
    borderRadius: radius.capsule,
    paddingHorizontal: space.sm,
    paddingVertical: PILL_PADDING,
  },
  pillText: { fontWeight: '600' },
  step: { width: layout.minTouch, alignItems: 'center', justifyContent: 'center' },
  stepCircle: {
    width: STEP_CIRCLE,
    height: STEP_CIRCLE,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radius.capsule,
  },
  count: { alignItems: 'flex-start', paddingHorizontal: space.sm },
  week: { flexDirection: 'row' },
  letters: { borderBottomWidth: StyleSheet.hairlineWidth },
  letter: { flex: 1, textAlign: 'center', fontWeight: '600' },
  target: { flex: 1 },
  cell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: DOT_GAP,
  },
  ring: { alignItems: 'center', justifyContent: 'center', borderRadius: radius.capsule },
  number: { fontVariant: numberVariant },
  dot: { width: DOT, height: DOT, borderRadius: radius.capsule },
});
