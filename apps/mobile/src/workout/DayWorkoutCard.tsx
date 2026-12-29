import { useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  cubicBezier,
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  LinearTransition,
  ReduceMotion,
} from 'react-native-reanimated';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { Chevron, ROW_INSET } from '../components/LinkRow.tsx';
import { PencilIcon } from '../components/PencilIcon.tsx';
import { PressableScale } from '../components/PressableScale.tsx';
import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { easeOut } from '../motion/curves.ts';
import { plural } from '../text/plural.ts';
import { layout, numberVariant, press, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { lastTimeSet } from './lastTime.ts';
import { clockText } from './pastWorkouts.ts';
import { completedSets, type WeightUnit, type Workout, type WorkoutExercise } from './workout.ts';
import { durationText } from './workoutSummary.ts';

const UNFOLD_MS = 220;
const TURN_MS = 200;
const FOLD_FADE_MS = 150;

/** The pencil and the chevron. */
const ICON_SIZE = 18;

/** How far the pencil's touch target reaches past the pencil on each side. */
const PENCIL_MARGIN = (layout.minTouch - ICON_SIZE) / 2;

/** The card, what's in it and the cards below it move together as it opens. Left out under Reduce Motion, which keeps the fades. */
const unfold = LinearTransition.duration(UNFOLD_MS)
  .easing(easeOut)
  .reduceMotion(ReduceMotion.Never);

const appear = FadeIn.duration(UNFOLD_MS).easing(easeOut).reduceMotion(ReduceMotion.Never);
const vanish = FadeOut.duration(FOLD_FADE_MS).easing(easeOut).reduceMotion(ReduceMotion.Never);

type DayWorkoutCardProps = { workout: Workout; unit: WeightUnit; onEdit: () => void };

/** One workout of a day, named by its routine day or else its time: a summary that opens to its exercises and their ticked sets, with a pencil that opens the editor. One with nothing logged has nothing to open, so it has the pencil and no chevron. */
export function DayWorkoutCard({ workout, unit, onEdit }: DayWorkoutCardProps) {
  const { palette } = useAppearance();
  const reduceMotion = useReduceMotion();
  const catalogue = useCatalogue();
  const stacked = useWindowDimensions().fontScale >= layout.largerTextFrom;
  const [expanded, setExpanded] = useState(false);

  const moving = reduceMotion ? {} : { layout: unfold };
  const from = workout.routineDay;
  const isEmpty = workout.exercises.length === 0;
  // The editor can remove the last exercise while the card is open, which leaves nothing to show open or to tap closed.
  const open = expanded && !isEmpty;
  const time = clockText(new Date(workout.startedAt));
  const duration = durationText(workout);
  const sets = plural(completedSets(workout), 'set');

  const preview = isEmpty
    ? 'No exercises logged.'
    : workout.exercises.map(({ exerciseId }) => catalogue.nameOf(exerciseId)).join(', ');

  const summary = (
    <Animated.View {...moving} style={[styles.main, stacked ? styles.mainStacked : null]}>
      <Animated.View {...moving} style={stacked ? null : styles.what}>
        <Text numberOfLines={2} style={[type.headline, styles.number, { color: palette.label }]}>
          {from === null ? time : from.dayName}
        </Text>
        {from === null ? null : (
          <Text style={[type.footnote, styles.number, { color: palette.secondary }]}>
            {`${time}, ${from.routineName}`}
          </Text>
        )}
        {open ? null : (
          <Animated.Text
            entering={appear}
            exiting={vanish}
            numberOfLines={1}
            style={[type.footnote, { color: palette.secondary }]}
          >
            {preview}
          </Animated.Text>
        )}
      </Animated.View>
      <Animated.View {...moving} style={stacked ? null : styles.amount}>
        <Text style={[styles.duration, styles.number, { color: palette.label }]}>{duration}</Text>
        <Text style={[type.caption, styles.number, { color: palette.secondary }]}>{sets}</Text>
      </Animated.View>
    </Animated.View>
  );

  const spokenName = from === null ? time : `${from.dayName}, ${from.routineName}, ${time}`;

  const spoken = [spokenName, duration, sets, plural(workout.exercises.length, 'exercise')].join(
    ', ',
  );

  return (
    <Animated.View {...moving} style={[styles.card, { backgroundColor: palette.card }]}>
      <LayoutAnimationConfig skipEntering skipExiting>
        <Animated.View {...moving}>
          {isEmpty ? (
            <View
              accessible
              accessibilityLabel={`${spokenName}, ${duration}, ${preview}`}
              style={styles.summary}
            >
              {summary}
              <View style={styles.pencilRoom} />
            </View>
          ) : (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={spoken}
              accessibilityState={{ expanded: open }}
              pressedScale={0.985}
              onPress={() => setExpanded((wasOpen) => !wasOpen)}
              style={styles.summary}
            >
              {summary}
              <View style={styles.pencilRoom} />
              <Animated.View {...moving}>
                <TurningChevron open={open} reduceMotion={reduceMotion} />
              </Animated.View>
            </PressableScale>
          )}
          {/* Laid over the room left for it, not put inside the button that opens the card, so each is its own button to a finger and to a screen reader. */}
          <Animated.View
            {...moving}
            style={[styles.pencil, isEmpty ? styles.pencilAtEnd : styles.pencilBeforeChevron]}
          >
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Edit workout, ${spokenName}`}
              accessibilityHint="Change its sets and exercises, or delete it."
              pressedScale={press.iconScale}
              onPress={onEdit}
              pressableStyle={styles.fill}
              style={[styles.fill, styles.pencilIcon]}
            >
              <PencilIcon size={ICON_SIZE} />
            </PressableScale>
          </Animated.View>
        </Animated.View>
        {open ? (
          <Animated.View entering={appear} exiting={vanish}>
            {workout.exercises.map((exercise) => (
              <ExerciseSets key={exercise.id} exercise={exercise} unit={unit} />
            ))}
          </Animated.View>
        ) : null}
      </LayoutAnimationConfig>
    </Animated.View>
  );
}

/** Turns down as the card opens. An SVG's colour can't be animated by a style, so an accent one fades in over the grey one. */
function TurningChevron({ open, reduceMotion }: { open: boolean; reduceMotion: boolean }) {
  const { palette } = useAppearance();

  const timing = {
    transitionDuration: reduceMotion ? 0 : TURN_MS,
    transitionTimingFunction: cubicBezier(...press.easing),
  };

  return (
    <Animated.View
      testID="workout-chevron"
      style={[
        { transform: [{ rotate: open ? '90deg' : '0deg' }], transitionProperty: 'transform' },
        timing,
      ]}
    >
      <Chevron />
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { opacity: open ? 1 : 0, transitionProperty: 'opacity' },
          timing,
        ]}
      >
        <Chevron color={palette.accent} />
      </Animated.View>
    </Animated.View>
  );
}

function ExerciseSets({ exercise, unit }: { exercise: WorkoutExercise; unit: WeightUnit }) {
  const { palette } = useAppearance();
  const name = useCatalogue().nameOf(exercise.exerciseId);
  const done = exercise.sets.filter((set) => set.done);
  const sets = done.map((set) => ({ id: set.id, ...lastTimeSet(set, unit) }));

  const spoken =
    sets.length === 0
      ? ['no sets done']
      : sets.map((set, index) => `set ${index + 1}, ${set.spoken}`);

  return (
    <View>
      <View style={[styles.hairline, { backgroundColor: palette.separator }]} />
      <View accessible accessibilityLabel={[name, ...spoken].join(', ')} style={styles.exercise}>
        <Text style={[styles.name, { color: palette.label }]}>{name}</Text>
        {sets.length === 0 ? (
          <Text style={[type.footnote, { color: palette.secondary }]}>No sets done</Text>
        ) : (
          <View style={styles.sets}>
            {sets.map((set) => (
              <View key={set.id} style={[styles.pill, { backgroundColor: palette.bg }]}>
                <Text style={[type.footnote, styles.number, { color: palette.label }]}>
                  {set.text}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, overflow: 'hidden' },
  summary: {
    minHeight: layout.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: ROW_INSET,
    paddingVertical: space.md,
  },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md },
  mainStacked: { flexDirection: 'column', alignItems: 'stretch', gap: space.xxs },
  what: { flex: 1, minWidth: 0, gap: space.xxs },
  amount: { alignItems: 'flex-end', gap: space.xxs },
  duration: { ...type.subheadline, fontSize: 14, lineHeight: 19, fontWeight: '600' },
  number: { fontVariant: numberVariant },
  hairline: { height: StyleSheet.hairlineWidth, marginLeft: ROW_INSET },
  fill: { flex: 1 },
  pencilRoom: { width: ICON_SIZE },
  pencil: { position: 'absolute', top: 0, bottom: 0, width: layout.minTouch },
  pencilAtEnd: { right: ROW_INSET - PENCIL_MARGIN },
  pencilBeforeChevron: { right: ROW_INSET + ICON_SIZE + space.md - PENCIL_MARGIN },
  pencilIcon: { alignItems: 'center', justifyContent: 'center' },
  exercise: { paddingHorizontal: ROW_INSET, paddingVertical: space.md, gap: space.sm },
  name: { ...type.headline, fontSize: 16, lineHeight: 21 },
  sets: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { borderRadius: 9, paddingVertical: space.xs, paddingHorizontal: 9 },
});
