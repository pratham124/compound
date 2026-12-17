import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  interpolateColor,
  ReduceMotion,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { PressableScale } from '../components/PressableScale.tsx';
import { layout, press, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { WRAPPER_OFF_MS } from './loggerMotion.ts';

const FINISH_HEIGHT = 36;

const FINISH_SLOP = {
  top: (layout.minTouch - FINISH_HEIGHT) / 2,
  bottom: (layout.minTouch - FINISH_HEIGHT) / 2,
};

const CHECK_PATH = 'M5 12.5l4.5 4.5L19 7.5';

// ReduceMotion.Never, because the colour change is the only cue under Reduce Motion.
const READY = {
  duration: 200,
  easing: Easing.bezier(...press.easing),
  reduceMotion: ReduceMotion.Never,
};

const UNREADY = { duration: 150, reduceMotion: ReduceMotion.Never };

const AnimatedPath = Animated.createAnimatedComponent(Path);

type FinishButtonProps = {
  /** Every set is done. */
  complete: boolean;
  finishing: boolean;
  onFinish: () => void;
};

export function FinishButton({ complete, finishing, onFinish }: FinishButtonProps) {
  const { palette } = useAppearance();
  const ready = useSharedValue(complete ? 1 : 0);

  useEffect(() => {
    ready.set(complete ? withDelay(WRAPPER_OFF_MS, withTiming(1, READY)) : withTiming(0, UNREADY));
  }, [complete, ready]);

  const fillStyle = useAnimatedStyle(() => ({ opacity: ready.get() }));

  const contentColour = (progress: number) => {
    'worklet';

    return interpolateColor(progress, [0, 1], [palette.accent, palette.onAccent]);
  };

  const labelStyle = useAnimatedStyle(() => ({ color: contentColour(ready.get()) }));
  const checkProps = useAnimatedProps(() => ({ stroke: contentColour(ready.get()) }));

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel="Finish"
      accessibilityState={{ busy: finishing, disabled: finishing }}
      disabled={finishing}
      hitSlop={FINISH_SLOP}
      onPress={onFinish}
      style={[styles.finish, { backgroundColor: palette.accentSoft }]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.fill,
          { backgroundColor: palette.accent },
          fillStyle,
        ]}
      />
      {finishing ? (
        <ActivityIndicator color={complete ? palette.onAccent : palette.accent} />
      ) : (
        <>
          <Svg width={14} height={14} viewBox="0 0 24 24" accessible={false}>
            <AnimatedPath
              animatedProps={checkProps}
              d={CHECK_PATH}
              fill="none"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
          <Animated.Text style={[type.subheadline, styles.strong, labelStyle]}>
            Finish
          </Animated.Text>
        </>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  finish: {
    minHeight: FINISH_HEIGHT,
    minWidth: layout.minTouch,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.capsule,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
  },
  fill: { borderRadius: radius.capsule },
  strong: { fontWeight: '600' },
});
