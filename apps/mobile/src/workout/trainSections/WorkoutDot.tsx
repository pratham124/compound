import { useLayoutEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { useReduceMotion } from '../../accessibility/useReduceMotion.ts';
import { easeOut } from '../../motion/curves.ts';
import type { WorkoutId } from '../workout.ts';

/** A workout just finished, whose dot should be seen arriving. */
export type Arrival = {
  id: WorkoutId;
  /** Whether Train is showing. It redraws under Workout done, where nobody would see the dot arrive. */
  visible: boolean;
  /** Called as the dot starts arriving, or once Train shows if no dot will, so it happens once. */
  onShown: () => void;
};

/** Lets the screen going back to Train finish sliding away first. */
export const ARRIVE_DELAY_MS = 400;
const FROM_SCALE = 0.9;
const arrive = { duration: 240, easing: easeOut, reduceMotion: ReduceMotion.Never };

type WorkoutDotProps = {
  testID: string;
  arrival: Arrival | null;
  style: StyleProp<ViewStyle>;
};

/** The filled dot on a workout day. For a workout just finished it fades in and grows, or only fades under Reduce Motion. */
export function WorkoutDot({ testID, arrival, style }: WorkoutDotProps) {
  const reduceMotion = useReduceMotion();
  const waiting = arrival !== null;
  const visible = arrival?.visible ?? true;
  const onShown = arrival?.onShown;
  const progress = useSharedValue(waiting ? 0 : 1);

  useLayoutEffect(() => {
    if (!waiting) {
      return;
    }

    progress.set(0);

    if (visible) {
      progress.set(withDelay(ARRIVE_DELAY_MS, withTiming(1, arrive), ReduceMotion.Never));
      onShown?.();
    }
  }, [waiting, visible, onShown, progress]);

  const arriving = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ scale: reduceMotion ? 1 : FROM_SCALE + (1 - FROM_SCALE) * progress.get() }],
  }));

  return <Animated.View testID={testID} style={[style, arriving]} />;
}
