import { useMemo, useState } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text } from 'react-native';

import { ClayButton } from '../components/ClayButton.tsx';
import { plural } from '../text/plural.ts';
import { chatButton, layout, space, titleFit, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { DayWorkouts, type FindWorkout } from './DayWorkouts.tsx';
import { MonthCalendar } from './MonthCalendar.tsx';
import {
  dayOf,
  firstWorkoutMonth,
  monthOf,
  monthTitle,
  startOfDay,
  workoutsByDay,
  workoutsByMonth,
  type DayKey,
  type Month,
  type PastWorkoutsState,
} from './pastWorkouts.ts';
import type { WeightUnit, WorkoutId } from './workout.ts';
import { workoutDateText } from './workoutSummary.ts';

type PastWorkoutsProps = {
  past: PastWorkoutsState;
  now: Date;
  unit: WeightUnit;
  /** The day to open on. Null, or a day still to come, opens on this month's newest workout day. */
  initialDay: DayKey | null;
  find: FindWorkout;
  onRetry: () => void;
  onEdit: (id: WorkoutId) => void;
};

/** Every finished workout on a month calendar (`workouts` in the mockup), from the phone's own database. */
export function PastWorkouts({
  past,
  now,
  unit,
  initialDay,
  find,
  onRetry,
  onEdit,
}: PastWorkoutsProps) {
  const { palette } = useAppearance();
  const thisMonth = monthOf(now);

  const [picked, setPicked] = useState(
    initialDay !== null && initialDay <= dayOf(now) ? initialDay : null,
  );

  const [month, setMonth] = useState(picked === null ? thisMonth : monthOf(startOfDay(picked)));
  const workouts = past.kind === 'ready' ? past.workouts : null;
  const byDay = useMemo(() => (workouts === null ? null : workoutsByDay(workouts)), [workouts]);

  const byMonth = useMemo(() => (workouts === null ? null : workoutsByMonth(workouts)), [workouts]);

  const firstMonth = firstWorkoutMonth(workouts ?? []) ?? thisMonth;
  const newest = byMonth?.get(thisMonth)?.[0];
  const newestDay = newest === undefined ? null : dayOf(new Date(newest.startedAt));

  function selectedOn(shown: Month) {
    const opensOn = shown === thisMonth ? newestDay : null;

    return shown === month ? (picked ?? opensOn) : opensOn;
  }

  const selected = selectedOn(month);

  function countText(shown: Month) {
    if (byMonth === null) {
      return null;
    }

    return plural(byMonth.get(shown)?.length ?? 0, 'workout');
  }

  function showMonth(shown: Month) {
    setMonth(shown);
    setPicked(null);
    AccessibilityInfo.announceForAccessibility(
      [monthTitle(shown), countText(shown)].filter((text) => text !== null).join(', '),
    );
  }

  function selection() {
    if (byDay === null) {
      return null;
    }

    if (selected === null) {
      return byMonth?.has(month) ? (
        <Text style={[type.footnote, styles.hint, { color: palette.secondary }]}>
          Tap a day to see its workouts.
        </Text>
      ) : null;
    }

    const entries = byDay.get(selected);

    return entries === undefined ? (
      <Text style={[type.footnote, styles.hint, { color: palette.secondary }]}>
        {`No workout on ${workoutDateText(startOfDay(selected).getTime(), now)}.`}
      </Text>
    ) : (
      <DayWorkouts
        day={selected}
        entries={entries}
        unit={unit}
        now={now}
        find={find}
        onEdit={onEdit}
      />
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: palette.bg }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={titleFit.minimumFontScale}
        style={[type.largeTitle, { color: palette.label }]}
      >
        Workouts
      </Text>
      {past.kind === 'failed' ? (
        <ClayButton fit="block" label="Could not open past workouts. Retry" onPress={onRetry} />
      ) : null}
      <MonthCalendar
        month={month}
        earliest={firstMonth < month ? firstMonth : month}
        latest={thisMonth}
        onMonth={showMonth}
        countOf={countText}
        byDay={byDay}
        today={dayOf(now)}
        selectedOn={selectedOn}
        onDay={setPicked}
      />
      {selection()}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: layout.cardGap,
    padding: layout.screenMargin,
    paddingBottom: chatButton.touch + space.xxl,
  },
  hint: { paddingHorizontal: space.lg },
});
