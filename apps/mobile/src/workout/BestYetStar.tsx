import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useReducedMotion,
  withTiming,
  type LayoutAnimation,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { press } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';

const SPARKLE_PATH =
  'M6 0c.4 2.9 1.6 4.1 6 6-4.4 1.9-5.6 3.1-6 6-.4-2.9-1.6-4.1-6-6 4.4-1.9 5.6-3.1 6-6z';

export const STAR_SIZE = 12;
const ENTER_MS = 240;
const EXIT_MS = 150;
const FROM_SCALE = 0.9;

// The fades opt out of Reduce Motion, which would otherwise snap them; only the pop is dropped.
function arrive(reduceMotion: boolean) {
  return (): LayoutAnimation => {
    'worklet';
    const easing = Easing.bezier(...press.easing);
    const fadeIn = withTiming(1, { duration: ENTER_MS, easing, reduceMotion: ReduceMotion.Never });

    return reduceMotion
      ? { initialValues: { opacity: 0 }, animations: { opacity: fadeIn } }
      : {
          initialValues: { opacity: 0, transform: [{ scale: FROM_SCALE }] },
          animations: {
            opacity: fadeIn,
            transform: [{ scale: withTiming(1, { duration: ENTER_MS, easing }) }],
          },
        };
  };
}

function leave(): LayoutAnimation {
  'worklet';

  return {
    initialValues: { opacity: 1 },
    animations: {
      opacity: withTiming(0, {
        duration: EXIT_MS,
        easing: Easing.bezier(...press.easing),
        reduceMotion: ReduceMotion.Never,
      }),
    },
  };
}

/**
 * The gold sparkle beside a set number that beats a PR. Its slot is always there, so the star coming or going never moves
 * the row; the set number's own label says "best yet" to screen readers.
 */
export function BestYetStar({ shown }: { shown: boolean }) {
  const { palette } = useAppearance();
  const reduceMotion = useReducedMotion();

  return (
    <View
      testID="best-yet-slot"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={styles.slot}
    >
      {shown ? (
        <Animated.View testID="best-yet-star" entering={arrive(reduceMotion)} exiting={leave}>
          <Svg width={STAR_SIZE} height={STAR_SIZE} viewBox="0 0 12 12">
            <Path d={SPARKLE_PATH} fill={palette.bestYet} />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  slot: { width: STAR_SIZE, height: STAR_SIZE },
});
