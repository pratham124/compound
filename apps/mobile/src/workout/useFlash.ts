import { useEffect } from 'react';
import {
  Easing,
  interpolateColor,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { press } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { FLASH_MS } from './loggerMotion.ts';

/** The card background, which flashes to the soft accent each time `flashToken` rises above zero and then fades back. */
export function useFlash(flashToken: number) {
  const { palette } = useAppearance();
  const flash = useSharedValue(0);

  useEffect(() => {
    if (flashToken > 0) {
      flash.set(1);
      flash.set(
        withTiming(0, {
          duration: FLASH_MS,
          easing: Easing.bezier(...press.easing),
          reduceMotion: ReduceMotion.Never,
        }),
      );
    }
  }, [flashToken, flash]);

  return useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(flash.get(), [0, 1], [palette.card, palette.accentSoft]),
  }));
}
