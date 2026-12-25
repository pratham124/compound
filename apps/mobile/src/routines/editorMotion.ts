import {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight,
} from 'react-native-reanimated';

import { motion, press } from '../theme/tokens.ts';

export const easeOut = Easing.bezier(...press.easing);

export const itemEntering = FadeIn.duration(motion.noticeMs)
  .easing(easeOut)
  .reduceMotion(ReduceMotion.Never);

export const itemExiting = FadeOut.duration(150).easing(easeOut).reduceMotion(ReduceMotion.Never);

/** A sheet's step sliding in from, and back out to, its own side; a crossfade under Reduce Motion. */
export function stepSlide(side: 'left' | 'right', reduceMotion: boolean) {
  if (reduceMotion) {
    return {
      entering: FadeIn.duration(motion.editorStepMs).reduceMotion(ReduceMotion.Never),
      exiting: FadeOut.duration(motion.editorStepMs).reduceMotion(ReduceMotion.Never),
    };
  }

  const entering = side === 'left' ? SlideInLeft : SlideInRight;
  const exiting = side === 'left' ? SlideOutLeft : SlideOutRight;

  return {
    entering: entering.duration(motion.editorStepMs).easing(easeOut),
    exiting: exiting.duration(motion.editorStepMs).easing(easeOut),
  };
}

/** Critically damped iOS-style spring (ζ ≈ 1.00): fast initial launch, silky deceleration tail, zero bounce. */
export const DAY_GLIDE_SPRING = { damping: 33, stiffness: 320, mass: 0.85 } as const;

/** Lift settings for a held item: a small rise and a deeper shadow, none of it under Reduce Motion. */
export function liftSettings(reduceMotion: boolean) {
  return {
    activeItemScale: reduceMotion ? 1 : 1.03,
    activeItemShadowOpacity: reduceMotion ? 0 : 0.22,
    activationAnimationDuration: reduceMotion ? 0 : motion.noticeMs,
    dropAnimationDuration: reduceMotion ? motion.noticeMs : motion.editorStepMs,
    dragActivationDelay: 300,
    hapticsEnabled: false,
  };
}
