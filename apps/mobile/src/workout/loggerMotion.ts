import {
  cubicBezier,
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  ReduceMotion,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { motion, press } from '../theme/tokens.ts';

export const ARM_COLOUR_MS = 120;
export const FLASH_MS = 700;
export const ROW_EXIT_MS = 150;
export const ROW_SLIDE_MS = 200;

/** How long the protein bar's wrapper takes to slide off. The Finish button starts filling when it ends. */
export const WRAPPER_OFF_MS = 220;

export const closeGap = LinearTransition.duration(200)
  .easing(Easing.bezier(...press.easing))
  .reduceMotion(ReduceMotion.System);

export const ringFade = {
  transitionProperty: 'opacity',
  transitionDuration: 150,
  transitionTimingFunction: cubicBezier(...press.easing),
} as const;

export const upNextColour = {
  transitionProperty: 'color',
  transitionDuration: 150,
  transitionTimingFunction: 'ease',
} as const;

export const colourEase = Easing.bezier(0.25, 0.1, 0.25, 1);

const REST_ENTER_MS = 240;
const REST_RISE = 12;

// RestPill picks the rise or the fade from the live Reduce Motion setting, so neither checks it again. Reanimated reads
// the setting once at launch; when the two disagreed, its snapped entrance sometimes left the pill invisible.
export const restRiseIn = FadeInDown.duration(REST_ENTER_MS)
  .easing(Easing.bezier(...press.easing))
  .withInitialValues({ transform: [{ translateY: REST_RISE }] })
  .reduceMotion(ReduceMotion.Never);

export const restFadeIn = FadeIn.duration(REST_ENTER_MS)
  .easing(Easing.bezier(...press.easing))
  .reduceMotion(ReduceMotion.Never);

export const restFadeOut = FadeOut.duration(150)
  .easing(Easing.bezier(...press.easing))
  .reduceMotion(ReduceMotion.Never);

/** The hourglass's sand moving to a new level. Hourglass itself jumps under Reduce Motion. */
export const sandShift = {
  duration: 200,
  easing: Easing.bezier(...motion.segmentSlideEasing),
  reduceMotion: ReduceMotion.Never,
};

/** The clock and sand turning warm for the last seconds, or cooling again. Reduce Motion switches them at once. */
export const warmShift = {
  duration: 300,
  easing: colourEase,
  reduceMotion: ReduceMotion.Never,
};

/** A thick stream of sand on each ±15 s tap: on fast, off slower. Tapped again mid-pour, it picks up from where it is. */
export const pourSand = () => {
  const easing = Easing.bezier(...press.easing);

  return withSequence(
    ReduceMotion.Never,
    withTiming(1, { duration: 80, easing, reduceMotion: ReduceMotion.Never }),
    withTiming(0, { duration: 240, easing, reduceMotion: ReduceMotion.Never }),
  );
};
