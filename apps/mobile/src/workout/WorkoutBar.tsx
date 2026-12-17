import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { Button } from '../components/Button.tsx';
import { layout, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { FinishButton } from './FinishButton.tsx';
import { closeGap } from './loggerMotion.ts';
import { ProteinBar } from './ProteinBar.tsx';
import { WorkoutClock } from './WorkoutClock.tsx';

type WorkoutBarProps = {
  startedAt: number;
  done: number;
  total: number;
  segments: readonly number[];
  error: boolean;
  finishing: boolean;
  onFinish: () => void;
  onRetry: () => void;
};

export function WorkoutBar({
  startedAt,
  done,
  total,
  segments,
  error,
  finishing,
  onFinish,
  onRetry,
}: WorkoutBarProps) {
  const { palette } = useAppearance();
  const { fontScale } = useWindowDimensions();
  const large = fontScale >= layout.largerTextFrom;

  return (
    <Animated.View layout={closeGap} style={[styles.bar, { backgroundColor: palette.bg }]}>
      <View style={[styles.top, large ? styles.topLarge : null]}>
        <WorkoutClock startedAt={startedAt} />
        <Text
          accessibilityRole="header"
          style={[type.headline, styles.title, { color: palette.label }]}
        >
          Workout
        </Text>
        <FinishButton
          complete={total > 0 && done >= total}
          finishing={finishing}
          onFinish={onFinish}
        />
      </View>
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={`${done} of ${total} sets done`}
        accessibilityValue={{ min: 0, max: total, now: done }}
        style={[styles.progress, large ? styles.progressLarge : null]}
      >
        <ProteinBar
          done={done}
          total={total}
          segments={segments}
          style={large ? styles.proteinLarge : styles.protein}
        />
        <Text style={[type.footnote, styles.count, { color: palette.secondary }]}>
          {done} of {total} sets
        </Text>
      </View>
      {error ? (
        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)}>
          <Button palette={palette} label="Save failed. Retry" variant="quiet" onPress={onRetry} />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.xs,
    paddingBottom: space.lg,
    gap: space.xs,
  },
  top: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  topLarge: { flexDirection: 'column', alignItems: 'stretch' },
  title: { flexGrow: 1, flexShrink: 1, textAlign: 'center' },
  progress: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xs },
  progressLarge: { flexDirection: 'column', alignItems: 'stretch', gap: space.xs },
  protein: { flex: 1 },
  proteinLarge: { alignSelf: 'stretch' },
  count: { fontVariant: ['tabular-nums'] },
});
