import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import Animated, { Easing, FadeIn, ReduceMotion } from 'react-native-reanimated';

import { ClayButton, GLYPH } from '../../src/components/ClayButton.tsx';
import { MochiFlex } from '../../src/components/MochiFlex.tsx';
import { LinkRow, RowCard } from '../../src/components/LinkRow.tsx';
import { uuidv7 } from '../../src/localDatabase/uuidv7.ts';
import { RoutineDayId } from '../../src/routines/routine.ts';
import { useRoutines } from '../../src/routines/RoutinesProvider.tsx';
import { layout, press, radius, space, type } from '../../src/theme/tokens.ts';
import { useAppearance } from '../../src/theme/useAppearance.ts';
import { releaseFinishedWorkoutHold } from '../../src/workout/finishedWorkoutHold.ts';
import { useSavedWorkout } from '../../src/workout/useSavedWorkout.ts';
import { completedSets, type Workout } from '../../src/workout/workout.ts';
import { durationText, workoutDateText } from '../../src/workout/workoutSummary.ts';

type StackTransitionNavigation = {
  addListener: (
    event: 'transitionEnd',
    listener: (event: { data: { closing: boolean } }) => void,
  ) => () => void;
};

const SUMMARY_MS = 180;
const SHEET_CLOSE_MS = 250;

// A fade isn't movement, so it stays under Reduce Motion.
const fade = () =>
  FadeIn.duration(SUMMARY_MS)
    .easing(Easing.bezier(...press.easing))
    .reduceMotion(ReduceMotion.Never);

const summaryFade = fade();

// Waits for the save-day sheet to slide away, which would otherwise hide the whole fade.
const savedFade = fade().delay(SHEET_CLOSE_MS);

export default function WorkoutFinishedScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { palette } = useAppearance();
  const router = useRouter();
  const navigation = useNavigation<StackTransitionNavigation>();
  const { workout, failed } = useSavedWorkout(id);

  useEffect(() => {
    const unsubscribe = navigation.addListener('transitionEnd', (event) => {
      if (!event.data.closing) {
        releaseFinishedWorkoutHold();
      }
    });

    return () => {
      unsubscribe();
      releaseFinishedWorkoutHold();
    };
  }, [navigation]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }}>
      <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={styles.content}>
        <View style={styles.heading}>
          <MochiFlex palette={palette} play={workout !== null} />
          <View style={styles.headingText}>
            <Text accessibilityRole="header" style={[type.largeTitle, { color: palette.label }]}>
              Workout done
            </Text>
            <Text style={[type.body, { color: palette.secondary }]}>
              {workout === null ? '' : workoutDateText(workout.startedAt)}
            </Text>
          </View>
        </View>
        {workout === null ? (
          <Text style={[type.body, { color: palette.label }]}>
            {failed ? 'Could not load this workout.' : 'Loading workout…'}
          </Text>
        ) : (
          <Summary workout={workout} />
        )}
        {workout === null ||
        workout.exercises.length === 0 ||
        workout.routineDay !== null ? null : (
          <SaveAsDay workout={workout} />
        )}
        <View style={styles.actions}>
          <ClayButton fit="block" label="Done" onPress={() => router.dismissTo('/train')} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function SaveAsDay({ workout }: { workout: Workout }) {
  const router = useRouter();
  const { state } = useRoutines();
  // Chosen here rather than in the sheet, so the saved routine can be found and this workout can't be saved twice.
  const [dayId] = useState(() => RoutineDayId.parse(uuidv7()));

  const savedTo =
    state.kind === 'ready'
      ? state.routines.find((routine) => routine.days.some((day) => day.id === dayId))
      : undefined;

  if (savedTo !== undefined) {
    return <SavedTo name={savedTo.name} />;
  }

  return (
    <RowCard>
      <LinkRow
        leading={<PlusBadge />}
        title="Save as a day"
        summary="Add to a routine"
        accessibilityLabel="Save as a day, add to a routine"
        onPress={() =>
          router.push({ pathname: '/train/save-day', params: { workout: workout.id, day: dayId } })
        }
      />
    </RowCard>
  );
}

function PlusBadge() {
  const { palette } = useAppearance();

  return (
    <View style={[styles.badge, { backgroundColor: palette.accentSoft }]}>
      <Svg width={18} height={18} viewBox="0 0 24 24" accessible={false}>
        <Path d={GLYPH.plus} stroke={palette.accent} strokeWidth={2.4} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

function SavedTo({ name }: { name: string }) {
  const { palette } = useAppearance();
  const message = `Saved to ${name}`;

  useEffect(() => {
    // Live regions work on Android only, where announcing as well would say it twice.
    if (Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  }, []);

  return (
    <Animated.Text
      entering={savedFade}
      accessibilityLiveRegion="polite"
      style={[type.body, styles.saved, { color: palette.secondary }]}
    >
      {message}
    </Animated.Text>
  );
}

function Summary({ workout }: { workout: Workout }) {
  const { palette } = useAppearance();
  const time = durationText(workout);
  const sets = completedSets(workout);

  return (
    <Animated.View entering={summaryFade} style={[styles.card, { backgroundColor: palette.card }]}>
      <View accessible accessibilityLabel={`Time: ${time}`} style={styles.summaryRow}>
        <Text style={[type.body, { color: palette.secondary }]}>Time</Text>
        <Text style={[type.body, styles.value, { color: palette.label }]}>{time}</Text>
      </View>
      <View style={[styles.separator, { backgroundColor: palette.separator }]} />
      <View accessible accessibilityLabel={`Sets done: ${sets}`} style={styles.summaryRow}>
        <Text style={[type.body, { color: palette.secondary }]}>Sets done</Text>
        <Text style={[type.body, styles.value, { color: palette.label }]}>{sets}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, padding: layout.screenMargin, gap: space.lg },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm },
  headingText: { flex: 1 },
  card: { borderRadius: radius.card, padding: space.sm },
  summaryRow: {
    minHeight: layout.minTouch,
    paddingHorizontal: 10,
    paddingVertical: space.sm,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  value: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  actions: { gap: space.md },
  badge: {
    width: 32,
    height: 32,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saved: { textAlign: 'center', paddingVertical: space.lg },
  separator: { height: StyleSheet.hairlineWidth, marginHorizontal: 10 },
});
