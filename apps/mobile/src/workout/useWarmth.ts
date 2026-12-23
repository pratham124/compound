import { useEffect } from 'react';
import { useSharedValue, withTiming } from 'react-native-reanimated';

import { warmShift } from './loggerMotion.ts';

/** 0 in a rest's usual colours, 1 in the warm ones of its last seconds. */
export function useWarmth({ low, reduceMotion }: { low: boolean; reduceMotion: boolean }) {
  const warmth = useSharedValue(low ? 1 : 0);

  useEffect(() => {
    const target = low ? 1 : 0;

    warmth.set(reduceMotion ? target : withTiming(target, warmShift));
  }, [low, reduceMotion, warmth]);

  return warmth;
}
