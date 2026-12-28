import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { useReduceMotion } from '../../accessibility/useReduceMotion.ts';
import { radius } from '../../theme/tokens.ts';
import { useAppearance } from '../../theme/useAppearance.ts';

const DROP =
  'M7 1.2C7 1.2 12.2 7.5 12.2 11.4C12.2 14.3 9.9 16.6 7 16.6C4.1 16.6 1.8 14.3 1.8 11.4C1.8 7.5 7 1.2 7 1.2Z';

const GLINT = 'M5.1 10.4C4.6 11.5 4.8 12.9 5.6 13.7';

type Bead = {
  right: number;
  top: number;
  width: number;
  height: number;
  /** How solid it is once formed. */
  peak: number;
  cycleMs: number;
  /** How far through its cycle it starts, from 0 to 1. */
  phase: number;
  /** How far down it sits when nothing moves. */
  rest: number;
};

/** Clear of the text at the tile's left. The cycles share no beat, so the four never fall into step. */
const BEADS = [
  { right: 36, top: 6, width: 10, height: 13, peak: 0.24, cycleMs: 4400, phase: 0, rest: 6 },
  { right: 64, top: 10, width: 8, height: 10, peak: 0.17, cycleMs: 5600, phase: 0.35, rest: 22 },
  { right: 22, top: 14, width: 7, height: 9, peak: 0.15, cycleMs: 6200, phase: 0.6, rest: 16 },
  { right: 92, top: 8, width: 8, height: 10, peak: 0.13, cycleMs: 5100, phase: 0.8, rest: 10 },
] as const satisfies readonly Bead[];

/** Where each part of a cycle ends, from 0 to 1. After the fall it stays out of sight until the next one forms. */
const FORMED = 0.18;
const LETS_GO = 0.42;
const FADES_FROM = 0.68;
const GONE = 0.9;

const FALL = 36;
const FORMS_FROM_SCALE = 0.6;

const form = Easing.out(Easing.cubic);
const fall = Easing.inOut(Easing.sin);

/** What a bead looks like at a point in its cycle: it swells, hangs, then stretches as it slides down and fades. */
function beadStyle(cycle: number, peak: number) {
  'worklet';
  const formed = form(interpolate(cycle, [0, FORMED], [0, 1], Extrapolation.CLAMP));
  const fallen = fall(interpolate(cycle, [LETS_GO, GONE], [0, 1], Extrapolation.CLAMP));
  const left = interpolate(cycle, [FADES_FROM, GONE], [1, 0], Extrapolation.CLAMP);
  const stretch = interpolate(fallen, [0, 0.4], [0, 1], Extrapolation.CLAMP);
  const scale = FORMS_FROM_SCALE + (1 - FORMS_FROM_SCALE) * formed;

  return {
    opacity: peak * formed * left,
    transform: [
      { translateY: FALL * fallen },
      { scaleX: scale * (1 - 0.08 * stretch) },
      { scaleY: scale * (1 + 0.12 * stretch) },
    ],
  };
}

function SlidingBead({ bead, moving }: { bead: Bead; moving: boolean }) {
  const { palette } = useAppearance();
  const reduceMotion = useReduceMotion();
  const cycle = useSharedValue(bead.phase);
  const { cycleMs, peak, rest } = bead;

  useEffect(() => {
    if (!moving || reduceMotion) {
      return;
    }

    // Reduce Motion is followed by hand: Reanimated's own handling would jump the bead to the end of its cycle.
    const steady = { easing: Easing.linear, reduceMotion: ReduceMotion.Never };

    // Carries on from where it was paused, then goes round from the top.
    cycle.set(
      withSequence(
        ReduceMotion.Never,
        withTiming(1, { ...steady, duration: cycleMs * (1 - cycle.get()) }),
        withTiming(0, { ...steady, duration: 0 }),
        withRepeat(
          withTiming(1, { ...steady, duration: cycleMs }),
          -1,
          false,
          undefined,
          ReduceMotion.Never,
        ),
      ),
    );

    return () => cancelAnimation(cycle);
  }, [cycle, cycleMs, moving, reduceMotion]);

  const slide = useAnimatedStyle(() =>
    reduceMotion
      ? { opacity: peak, transform: [{ translateY: rest }, { scaleX: 1 }, { scaleY: 1 }] }
      : beadStyle(cycle.get(), peak),
  );

  return (
    <Animated.View
      testID="condensation-bead"
      style={[
        styles.bead,
        { right: bead.right, top: bead.top, width: bead.width, height: bead.height },
        slide,
      ]}
    >
      <Svg width="100%" height="100%" viewBox="0 0 14 18" accessible={false}>
        <Path d={DROP} fill={palette.accent} />
        <Path
          d={GLINT}
          fill="none"
          stroke={palette.condensation.glint}
          strokeWidth={1.2}
          strokeLinecap="round"
        />
      </Svg>
    </Animated.View>
  );
}

/** Beads of condensation sliding down the right of a tile, as on a cold gym bottle, under a soft clay rim. */
export function CondensationBeads({ moving }: { moving: boolean }) {
  const { palette } = useAppearance();

  return (
    <View
      testID="condensation"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        styles.clip,
        { boxShadow: `inset 0 1.5px 0 ${palette.condensation.rim}` },
      ]}
    >
      {BEADS.map((bead) => (
        <SlidingBead key={bead.right} bead={bead} moving={moving} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { borderRadius: radius.row, overflow: 'hidden' },
  bead: { position: 'absolute' },
});
