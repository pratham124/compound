import type { Exercise } from '@compound/contracts';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { LayoutAnimationConfig } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ClayButton } from '../components/ClayButton.tsx';
import { DashedAddTile } from '../components/DashedAddTile.tsx';
import { LinkRow, ROW_INSET, RowCard } from '../components/LinkRow.tsx';
import { PressableScale } from '../components/PressableScale.tsx';
import type { Catalogue } from '../exercises/catalogue.ts';
import { openHint } from '../exercises/customExercise.ts';
import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { noticeMotion, slideLayout } from '../motion/layoutAnimations.ts';
import { plural } from '../text/plural.ts';
import { layout, space, titleFit, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import type { Routine, RoutineDay } from './routine.ts';
import { TargetRowText } from './routineRows.tsx';

function PageTitle({ title, subtitle }: { title: string; subtitle: string }) {
  const { palette } = useAppearance();

  return (
    <View style={styles.heading}>
      <Text
        accessibilityRole="header"
        adjustsFontSizeToFit
        minimumFontScale={titleFit.minimumFontScale}
        numberOfLines={2}
        style={[type.largeTitle, { color: palette.label }]}
      >
        {title}
      </Text>
      <Text style={[type.subheadline, { color: palette.secondary }]}>{subtitle}</Text>
    </View>
  );
}

/** A day's exercises on one line, for the row that opens it. */
function daySummary(day: RoutineDay, catalogue: Catalogue): string {
  return day.exercises.length === 0
    ? 'No exercises yet'
    : day.exercises.map(({ exerciseId }) => catalogue.nameOf(exerciseId)).join(', ');
}

type RoutinePageProps = {
  routine: Routine;
  onOpenDay: (day: RoutineDay) => void;
  onAddDay: () => void;
  addDayDisabled: boolean;
};

/** A routine (`routine` in the mockup): its days in rotation order, each opening its own page. */
export function RoutinePage({ routine, onOpenDay, onAddDay, addDayDisabled }: RoutinePageProps) {
  const { palette } = useAppearance();
  const catalogue = useCatalogue();

  return (
    <ScrollView
      style={{ backgroundColor: palette.bg }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <PageTitle title={routine.name} subtitle={plural(routine.days.length, 'day')} />
      <RowCard>
        {routine.days.map((day) => (
          <LinkRow
            key={day.id}
            title={day.name}
            summary={daySummary(day, catalogue)}
            accessibilityLabel={`${day.name}, ${plural(day.exercises.length, 'exercise')}`}
            onPress={() => onOpenDay(day)}
          />
        ))}
      </RowCard>
      <DashedAddTile label="Add a day" disabled={addDayDisabled} onPress={onAddDay} />
    </ScrollView>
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
  heading: { gap: space.xxs, marginBottom: space.xs },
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
