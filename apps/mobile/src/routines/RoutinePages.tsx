import type { Exercise } from '@compound/contracts';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { LayoutAnimationConfig, useAnimatedRef } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ClayButton } from '../components/ClayButton.tsx';
import { DashedAddTile } from '../components/DashedAddTile.tsx';
import { ROW_INSET, RowCard } from '../components/LinkRow.tsx';
import { PageTitle } from '../components/PageTitle.tsx';
import { PressableScale } from '../components/PressableScale.tsx';
import { openHint } from '../exercises/customExercise.ts';
import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { noticeMotion, slideLayout } from '../motion/layoutAnimations.ts';
import { plural } from '../text/plural.ts';
import { layout, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { DayRow } from './DayRow.tsx';
import type { Routine, RoutineDay, RoutineDayId } from './routine.ts';
import { TargetRowText } from './routineRows.tsx';
import { SortableDays } from './SortableDays.tsx';

const REFUSED = {
  'set-active': 'Could not make this the active routine. Try again.',
  move: 'Could not save the new order. Try again.',
} as const;

/** A change made on a routine's page that the database wouldn't save. */
export type RefusedChange = keyof typeof REFUSED;

type RoutinePageProps = {
  routine: Routine;
  /** The day Train shows first. Null when this isn't the current routine, or past workouts haven't been read. */
  nextDayId: RoutineDayId | null;
  refused?: RefusedChange | null;
  onOpenDay: (day: RoutineDay) => void;
  onMoveDay: (dayId: RoutineDayId, to: number) => void;
  onAddDay: () => void;
  addDayDisabled: boolean;
};

/** A routine (`routine` in the mockup): its days in rotation order, each opening its own page and dragged by its handle. */
export function RoutinePage({
  routine,
  nextDayId,
  refused = null,
  onOpenDay,
  onMoveDay,
  onAddDay,
  addDayDisabled,
}: RoutinePageProps) {
  const { palette } = useAppearance();
  const scroll = useAnimatedRef<Animated.ScrollView>();

  return (
    <Animated.ScrollView
      ref={scroll}
      style={{ backgroundColor: palette.bg }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <PageTitle title={routine.name} subtitle={plural(routine.days.length, 'day')} />
      <LayoutAnimationConfig skipEntering>
        {refused === null ? null : (
          <Animated.Text
            {...noticeMotion()}
            accessibilityRole="alert"
            style={[type.subheadline, { color: palette.danger }]}
          >
            {REFUSED[refused]}
          </Animated.Text>
        )}
        <Animated.View layout={slideLayout} style={styles.days}>
          <View style={styles.section}>
            <Text
              accessibilityRole="header"
              style={[type.subheadline, styles.heading, { color: palette.secondary }]}
            >
              Days
            </Text>
            {routine.days.length > 1 ? (
              <SortableDays
                days={routine.days}
                nextDayId={nextDayId}
                scroll={scroll}
                onOpenDay={onOpenDay}
                onMoveDay={onMoveDay}
              />
            ) : (
              <RowCard>
                {routine.days.map((day) => (
                  <DayRow
                    key={day.id}
                    day={day}
                    next={day.id === nextDayId}
                    onPress={() => onOpenDay(day)}
                  />
                ))}
              </RowCard>
            )}
          </View>
          <DashedAddTile label="Add a day" disabled={addDayDisabled} onPress={onAddDay} />
        </Animated.View>
      </LayoutAnimationConfig>
    </Animated.ScrollView>
  );
}

type DayPageProps = {
  routine: Routine;
  day: RoutineDay;
  starting: boolean;
  failed?: boolean;
  /** Why Start can't be pressed, or null when it can. */
  blocked: string | null;
  onOpenExercise: (exerciseId: Exercise['id']) => void;
  onStart: () => void;
};

/** One day of a routine (`day` in the mockup): its exercises with their targets, and Start pinned under them. */
export function DayPage({
  routine,
  day,
  starting,
  failed = false,
  blocked,
  onOpenExercise,
  onStart,
}: DayPageProps) {
  const { palette } = useAppearance();
  const catalogue = useCatalogue();
  const index = routine.days.findIndex((candidate) => candidate.id === day.id);

  return (
    <View style={[styles.fill, { backgroundColor: palette.bg }]}>
      <ScrollView
        style={styles.fill}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
      >
        <PageTitle
          title={day.name}
          subtitle={`${routine.name} · Day ${index + 1} of ${routine.days.length}`}
        />
        <RowCard>
          {day.exercises.length === 0 ? (
            <Text style={[type.subheadline, styles.empty, { color: palette.secondary }]}>
              No exercises yet.
            </Text>
          ) : null}
          {day.exercises.map((exercise) => {
            const entry = catalogue.find(exercise.exerciseId);
            const name = catalogue.nameOf(exercise.exerciseId);
            const accessibilityLabel = `${name}, ${plural(exercise.sets, 'set')} of ${plural(exercise.reps, 'rep')}`;

            if (entry === undefined) {
              return (
                <View
                  key={exercise.id}
                  accessible
                  accessibilityLabel={accessibilityLabel}
                  style={styles.exercise}
                >
                  <TargetRowText title={name} sets={exercise.sets} reps={exercise.reps} />
                </View>
              );
            }

            return (
              <PressableScale
                key={exercise.id}
                accessibilityRole="button"
                accessibilityLabel={accessibilityLabel}
                accessibilityHint={openHint(entry)}
                onPress={() => onOpenExercise(entry.id)}
                style={styles.exercise}
              >
                <TargetRowText title={name} sets={exercise.sets} reps={exercise.reps} />
              </PressableScale>
            );
          })}
        </RowCard>
      </ScrollView>
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.foot}>
        <LayoutAnimationConfig skipEntering>
          {failed ? (
            <Animated.Text
              {...noticeMotion()}
              accessibilityRole="alert"
              style={[type.subheadline, { color: palette.danger }]}
            >
              Could not start the workout. Try again.
            </Animated.Text>
          ) : null}
          {blocked === null ? null : (
            <Animated.Text
              layout={slideLayout}
              style={[type.footnote, { color: palette.secondary }]}
            >
              {blocked}
            </Animated.Text>
          )}
          <Animated.View layout={slideLayout}>
            <ClayButton
              fit="block"
              label={`Start ${day.name}`}
              icon="play"
              busy={starting}
              disabled={blocked !== null}
              onPress={onStart}
            />
          </Animated.View>
        </LayoutAnimationConfig>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: layout.screenMargin, gap: layout.cardGap, paddingBottom: space.xxl },
  days: { gap: layout.cardGap },
  section: { gap: space.sm },
  heading: { paddingHorizontal: space.xs, fontWeight: '600' },
  empty: { paddingHorizontal: ROW_INSET, paddingVertical: space.md },
  exercise: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: ROW_INSET,
    paddingVertical: 10,
  },
  foot: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.md,
    paddingBottom: space.sm,
    gap: space.sm,
  },
});
