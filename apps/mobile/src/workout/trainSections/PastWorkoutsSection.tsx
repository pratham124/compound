import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button.tsx';
import { LinkRow, RowCard } from '../../components/LinkRow.tsx';
import { useCatalogue } from '../../exercises/CustomExercisesProvider.tsx';
import { plural } from '../../text/plural.ts';
import { layout, numberVariant, radius, space, type } from '../../theme/tokens.ts';
import { useAppearance } from '../../theme/useAppearance.ts';
import { useNow } from '../../today/useNow.ts';
import {
  dayOf,
  startOfDay,
  WEEKDAY_LETTERS,
  weekOf,
  workoutsByDay,
  workoutsInWeek,
  type DayKey,
  type PastWorkout,
  type PastWorkoutsState,
} from '../pastWorkouts.ts';
import { durationText } from '../workoutSummary.ts';
import { sectionStyles } from './sectionStyles.ts';
import { WorkoutDot, type Arrival } from './WorkoutDot.tsx';

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
const shortWeekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });

type PastWorkoutsSectionProps = {
  past: PastWorkoutsState;
  /** Opens the calendar, on a day or on its own choice of day. */
  onOpen: (day: DayKey | null) => void;
  onRetry: () => void;
  arrival?: Arrival | null;
};

/** This week (`weekCard` in the mockup): a dot for each workout day, then the week's workouts and the way to the calendar. */
export function PastWorkoutsSection({
  past,
  onOpen,
  onRetry,
  arrival = null,
}: PastWorkoutsSectionProps) {
  const { palette } = useAppearance();
  const today = dayOf(useNow());
  const week = weekOf(today);
  const workouts = past.kind === 'ready' ? past.workouts : null;
  const thisWeek = workoutsInWeek(workouts ?? [], today);

  const byDay = workoutsByDay(thisWeek);

  // A second workout on a day leaves the dot that's already there alone.
  const arrivingDay = week.find((day) => {
    const onDay = byDay.get(day) ?? [];

    return onDay.length === 1 && onDay[0]?.id === arrival?.id;
  });

  const onShown = arrival?.onShown;

  const nothingArrives =
    arrival?.visible === true &&
    arrivingDay === undefined &&
    (workouts ?? []).some((workout) => workout.id === arrival.id);

  useEffect(() => {
    if (nothingArrives) {
      onShown?.();
    }
  }, [nothingArrives, onShown]);

  return (
    <View
      accessibilityLabel="Past workouts"
      style={[sectionStyles.card, { backgroundColor: palette.card }]}
    >
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[type.headline, { color: palette.label }]}>
          This week
        </Text>
        {workouts !== null ? (
          <Text style={[type.subheadline, styles.count, { color: palette.secondary }]}>
            {plural(thisWeek.length, 'workout')}
          </Text>
        ) : null}
      </View>
      <View style={styles.week}>
        {week.map((day, index) => (
          <WeekDay
            key={day}
            day={day}
            letter={WEEKDAY_LETTERS[index] ?? ''}
            today={today}
            workouts={workouts === null ? null : (byDay.get(day)?.length ?? 0)}
            arrival={day === arrivingDay ? arrival : null}
          />
        ))}
      </View>
      {past.kind === 'failed' ? (
        <Button
          palette={palette}
          label="Could not open past workouts. Retry"
          variant="quiet"
          onPress={onRetry}
        />
      ) : null}
      {workouts !== null && thisWeek.length === 0 ? (
        <Text style={[type.subheadline, styles.empty, { color: palette.secondary }]}>
          No workouts this week.
        </Text>
      ) : null}
      {workouts === null || workouts.length === 0 ? null : (
        <View style={styles.rows}>
          <RowCard>
            {thisWeek.map((workout) => (
              <WeekWorkout key={workout.id} workout={workout} onOpen={onOpen} />
            ))}
            <LinkRow
              title="See all workouts"
              accessibilityLabel="See all workouts"
              tone="accent"
              onPress={() => onOpen(null)}
            />
          </RowCard>
        </View>
      )}
    </View>
  );
}

/** Named by the routine day it was started from, or by its weekday when it was an empty workout. */
function WeekWorkout({ workout, onOpen }: { workout: PastWorkout; onOpen: (day: DayKey) => void }) {
  const started = new Date(workout.startedAt);
  const day = weekday.format(started);
  const time = durationText(workout);
  const exercises = workout.exerciseIds.map(useCatalogue().nameOf);
  const from = workout.routineDay;

  const { title, summary, spoken } =
    from === null
      ? {
          title: day,
          summary: exercises.length === 0 ? 'No exercises' : exercises.join(', '),
          spoken: `${day}, ${plural(exercises.length, 'exercise')}`,
        }
      : {
          title: from.dayName,
          summary: `${shortWeekday.format(started)}, ${from.routineName}`,
          spoken: `${from.dayName}, ${day}, ${from.routineName}`,
        };

  return (
    <LinkRow
      title={title}
      summary={summary}
      value={time}
      accessibilityLabel={`${spoken}, ${time}`}
      onPress={() => onOpen(dayOf(started))}
    />
  );
}

type WeekDayProps = {
  day: DayKey;
  letter: string;
  today: DayKey;
  /** Null while it isn't known, so the day claims nothing. */
  workouts: number | null;
  arrival: Arrival | null;
};

function weekDayLabel({ day, today, workouts }: WeekDayProps) {
  const parts = [weekday.format(startOfDay(day))];

  if (day > today) {
    return [...parts, 'still to come'].join(', ');
  }

  if (day === today) {
    parts.push('today');
  }

  if (workouts === 0) {
    parts.push(day === today ? 'no workout yet' : 'no workout');
  } else if (workouts !== null) {
    parts.push(plural(workouts, 'workout'));
  }

  return parts.join(', ');
}

function WeekDay(props: WeekDayProps) {
  const { palette } = useAppearance();
  const { day, letter, today, workouts, arrival } = props;
  const isToday = day === today;
  const done = workouts !== null && workouts > 0;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={weekDayLabel(props)}
      style={styles.day}
    >
      <Text
        style={[
          type.caption,
          isToday ? styles.todayLabel : styles.dayLabel,
          { color: isToday ? palette.accent : palette.secondary },
        ]}
      >
        {letter}
      </Text>
      <View
        testID={isToday ? 'today-ring' : undefined}
        style={[styles.ring, isToday ? { borderColor: palette.accent } : null]}
      >
        {done ? (
          <WorkoutDot
            testID={`dot-${day}`}
            arrival={arrival}
            style={[styles.dot, { backgroundColor: palette.accent }]}
          />
        ) : null}
        {done || isToday ? null : (
          <View style={[styles.dot, styles.emptyDot, { borderColor: palette.separatorStrong }]} />
        )}
      </View>
    </View>
  );
}

const DOT = 16;
const RING = 26;

const styles = StyleSheet.create({
  header: {
    minHeight: layout.minTouch,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.sm,
  },
  count: { fontVariant: numberVariant },
  week: { flexDirection: 'row', paddingBottom: space.sm },
  day: { flex: 1, alignItems: 'center', gap: space.xs },
  dayLabel: { fontWeight: '600' },
  todayLabel: { fontWeight: '700' },
  ring: {
    width: RING,
    height: RING,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.capsule,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  dot: { width: DOT, height: DOT, borderRadius: radius.capsule },
  emptyDot: { borderWidth: 1.5 },
  empty: { paddingVertical: space.sm },
  // The rows carry their own inset, so they line up with the heading only once the card's padding is taken back.
  rows: { marginHorizontal: -layout.cardPadding, marginBottom: -space.sm },
});
