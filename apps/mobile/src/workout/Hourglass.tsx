import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedProps,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { ClipPath, Defs, G, Path } from 'react-native-svg';

import { PressableScale } from '../components/PressableScale.tsx';
import { numberVariant, press, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { pourSand, sandShift } from './loggerMotion.ts';
import { REST_STEP_MS } from './rest.ts';
import { useWarmth } from './useWarmth.ts';

/** Each half is a button, so neither may drop under the 44 pt touch target. */
const BULB_WIDTH = 80;
const BULB_HEIGHT = 46;

export const GLASS = { width: BULB_WIDTH, height: BULB_HEIGHT * 2 } as const;

/** How far the sand's surface travels in a bulb between full and empty. */
const SAND = 39;

/** The neck's own trickle stops here, just above the −15 label. */
const TRICKLE_END = 15;

const topSurface = (level: number) => {
  'worklet';

  return BULB_HEIGHT - level * SAND;
};

const moundSurface = (level: number) => {
  'worklet';

  return BULB_HEIGHT - 1 - (1 - level) * SAND;
};

/** Both rims are open at the neck, so the two halves read as one glass. */
const BULBS = {
  top: {
    rim: 'M46.5 46C48 38 78.5 37 78.5 21V18Q78.5 1.5 62 1.5H18Q1.5 1.5 1.5 18V21C1.5 37 32 38 33.5 46',
    text: '+15',
    label: '15 seconds more',
    sand: (level: number) => {
      'worklet';
      const y = topSurface(level);

      return `M0 ${y}Q40 ${y + 4} 80 ${y}V46H0Z`;
    },
    pour: (level: number) => {
      'worklet';

      return `M40 0V${topSurface(level) + 3}`;
    },
  },
  bottom: {
    rim: 'M33.5 0C32 8 1.5 9 1.5 25V28Q1.5 44.5 18 44.5H62Q78.5 44.5 78.5 28V25C78.5 9 48 8 46.5 0',
    text: '−15',
    label: '15 seconds less',
    sand: (level: number) => {
      'worklet';
      const y = moundSurface(level);

      return `M0 ${y + 3}Q40 ${y - 3} 80 ${y + 3}V46H0Z`;
    },
    pour: (level: number) => {
      'worklet';

      return `M40 0V${moundSurface(level) + 1}`;
    },
  },
} as const;

const AnimatedPath = Animated.createAnimatedComponent(Path);

type HourglassProps = {
  /** The share of sand still in the top bulb, 0 to 1. */
  left: number;
  /** The rest is in its last seconds, so the sand is warm. */
  low: boolean;
  reduceMotion: boolean;
  onAdjust: (byMs: number) => void;
};

/** The rest's hourglass, whose bulbs are its buttons: the top one pours 15 s in, the bottom one lets 15 s through. */
export function Hourglass({ left, low, reduceMotion, onAdjust }: HourglassProps) {
  const level = useSharedValue(left);
  const warmth = useWarmth({ low, reduceMotion });
  const topPour = useSharedValue(0);
  const bottomPour = useSharedValue(0);

  useEffect(() => {
    level.set(reduceMotion ? left : withTiming(left, sandShift));
  }, [left, reduceMotion, level]);

  function adjust(byMs: number, pour: SharedValue<number>) {
    if (!reduceMotion) {
      pour.set(pourSand());
    }

    onAdjust(byMs);
  }

  return (
    <View>
      <Bulb
        half="top"
        level={level}
        pour={topPour}
        warmth={warmth}
        onPress={() => adjust(REST_STEP_MS, topPour)}
      />
      <Bulb
        half="bottom"
        level={level}
        pour={bottomPour}
        warmth={warmth}
        onPress={() => adjust(-REST_STEP_MS, bottomPour)}
      />
    </View>
  );
}

type BulbProps = {
  half: keyof typeof BULBS;
  level: SharedValue<number>;
  pour: SharedValue<number>;
  warmth: SharedValue<number>;
  onPress: () => void;
};

function Bulb({ half, level, pour, warmth, onPress }: BulbProps) {
  const { palette } = useAppearance();
  const bulb = BULBS[half];

  const sandColour = (progress: number) => {
    'worklet';

    return interpolateColor(progress, [0, 1], [palette.sand, palette.sandLow]);
  };

  const sandProps = useAnimatedProps(() => ({
    d: bulb.sand(level.get()),
    fill: sandColour(warmth.get()),
  }));

  const pourProps = useAnimatedProps(() => ({
    d: bulb.pour(level.get()),
    stroke: sandColour(warmth.get()),
    strokeWidth: 8 * pour.get(),
    opacity: pour.get(),
  }));

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={bulb.label}
      pressedScale={press.iconScale}
      pressRetentionOffset={8}
      onPress={onPress}
      style={styles[half]}
    >
      <Svg
        width={BULB_WIDTH}
        height={BULB_HEIGHT}
        viewBox={`0 0 ${BULB_WIDTH} ${BULB_HEIGHT}`}
        accessible={false}
      >
        <Defs>
          <ClipPath id={half}>
            <Path d={bulb.rim} />
          </ClipPath>
        </Defs>
        <Path d={bulb.rim} fill={palette.accentSoft} />
        <G clipPath={`url(#${half})`}>
          <AnimatedPath testID={`pour-${half}`} animatedProps={pourProps} />
          <AnimatedPath testID={`sand-${half}`} animatedProps={sandProps} />
          {half === 'bottom' ? <Trickle level={level} warmth={warmth} /> : null}
        </G>
        <Path
          d={bulb.rim}
          fill="none"
          stroke={palette.separatorStrong}
          strokeWidth={1.5}
          strokeLinecap="round"
        />
      </Svg>
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.face, styles[`${half}Face`]]}
      >
        <Text
          maxFontSizeMultiplier={1.3}
          style={[type.callout, styles.text, { color: palette.label }]}
        >
          {bulb.text}
        </Text>
      </View>
    </PressableScale>
  );
}

function Trickle({ level, warmth }: Pick<BulbProps, 'level' | 'warmth'>) {
  const { palette } = useAppearance();

  const props = useAnimatedProps(() => ({
    d: `M40 0V${Math.min(moundSurface(level.get()), TRICKLE_END)}`,
    stroke: interpolateColor(warmth.get(), [0, 1], [palette.accent, palette.restLow]),
  }));

  return <AnimatedPath animatedProps={props} strokeWidth={2} />;
}

// Each half shrinks toward the neck, so a pressed bulb never comes apart from the other. Its label sits in the wide part.
const styles = StyleSheet.create({
  top: { transformOrigin: 'center bottom' },
  bottom: { transformOrigin: 'center top' },
  face: { alignItems: 'center', justifyContent: 'center' },
  topFace: { paddingBottom: 8 },
  bottomFace: { paddingTop: 8 },
  text: { fontWeight: '700', fontVariant: numberVariant },
});
