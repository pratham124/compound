import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, { FadeIn, FadeInDown, ReduceMotion } from 'react-native-reanimated';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { Button } from '../components/Button.tsx';
import { easeOut } from '../motion/curves.ts';
import { space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { DayWorkoutCard } from './DayWorkoutCard.tsx';
import { startOfDay, type DayKey, type PastWorkout } from './pastWorkouts.ts';
import { sectionStyles } from './trainSections/sectionStyles.ts';
import type { WeightUnit, Workout, WorkoutId } from './workout.ts';
import { workoutDateText } from './workoutSummary.ts';

export type FindWorkout = (id: WorkoutId) => Promise<Workout | null>;

const DAY_MS = 180;
const DAY_RISE = 6;

const dayRise = FadeInDown.duration(DAY_MS)
  .easing(easeOut)
  .withInitialValues({ opacity: 0, transform: [{ translateY: DAY_RISE }] })
  .reduceMotion(ReduceMotion.Never);

const dayFade = FadeIn.duration(DAY_MS).easing(easeOut).reduceMotion(ReduceMotion.Never);

type DayState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; day: DayKey; workouts: readonly Workout[] };

type DayWorkoutsProps = {
  day: DayKey;
  entries: readonly PastWorkout[];
  unit: WeightUnit;
  now: Date;
  find: FindWorkout;
  onEdit: (id: WorkoutId) => void;
};

/** One day's workouts, each closed until it is tapped; another day starts them all closed again. The last day shown stays until the one tapped has been read, so nothing blinks. */
export function DayWorkouts({ day, entries, unit, now, find, onEdit }: DayWorkoutsProps) {
  const { palette } = useAppearance();
  const [state, setState] = useState<DayState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    let live = true;

    Promise.all(entries.map((entry) => find(entry.id))).then(
      (found) => {
        if (live) {
          setState({
            kind: 'ready',
            day,
            workouts: found.filter((workout) => workout !== null),
          });
        }
      },
      () => {
        if (live) {
          setState({ kind: 'failed' });
        }
      },
    );

    return () => {
      live = false;
    };
  }, [day, entries, find, attempt]);

  switch (state.kind) {
    case 'loading':
      return null;
    case 'failed':
      return (
        <Button
          palette={palette}
          label="Could not open this day's workouts. Retry"
          variant="quiet"
          onPress={() => setAttempt((n) => n + 1)}
        />
      );
    case 'ready': {
      const date = workoutDateText(startOfDay(state.day).getTime(), now);

      return (
        <Animated.View
          key={state.day}
          entering={reduceMotion ? dayFade : dayRise}
          accessibilityLabel={`Workouts on ${date}`}
          style={styles.day}
        >
          <Text
            accessibilityRole="header"
            style={[type.subheadline, sectionStyles.groupHeading, { color: palette.secondary }]}
          >
            {date}
          </Text>
          {state.workouts.map((workout) => (
            <DayWorkoutCard
              key={workout.id}
              workout={workout}
              unit={unit}
              onEdit={() => onEdit(workout.id)}
            />
          ))}
        </Animated.View>
      );
    }

    default: {
      const _exhaustive: never = state;

      return _exhaustive;
    }
  }
}

const styles = StyleSheet.create({
  day: { gap: space.sm, paddingTop: space.xl },
});
