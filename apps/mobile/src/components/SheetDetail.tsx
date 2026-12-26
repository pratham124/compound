import { useEffect, useRef, type ReactNode } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  SlideInRight,
  SlideOutRight,
} from 'react-native-reanimated';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { motion, press } from '../theme/tokens.ts';

const easeOut = Easing.bezier(...press.easing);

function detailMotion(reduceMotion: boolean) {
  if (reduceMotion) {
    return {
      entering: FadeIn.duration(motion.editorStepMs).reduceMotion(ReduceMotion.Never),
      exiting: FadeOut.duration(motion.sheetDetailExitMs).reduceMotion(ReduceMotion.Never),
    };
  }

  return {
    entering: SlideInRight.duration(motion.editorStepMs).easing(easeOut),
    exiting: SlideOutRight.duration(motion.sheetDetailExitMs).easing(easeOut),
  };
}

/**
 * A sheet's content, with `detail` slid over it from the right while there is one. For a page opened from inside a
 * sheet, where a second modal would stack two cards. The content stays mounted, so it is as it was on the way back.
 */
export function SheetDetail({
  detail,
  onBack,
  children,
}: {
  detail: ReactNode | null;
  onBack: () => void;
  children: ReactNode;
}) {
  const reduceMotion = useReduceMotion();
  const open = detail !== null;
  const latestOnBack = useRef(onBack);

  latestOnBack.current = onBack;

  useEffect(() => {
    if (!open) {
      return;
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      latestOnBack.current();

      return true;
    });

    return () => {
      subscription.remove();
    };
  }, [open]);

  return (
    <View style={styles.fill}>
      <View
        style={styles.fill}
        importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={open}
        pointerEvents={open ? 'none' : 'auto'}
      >
        {children}
      </View>
      {open ? (
        <Animated.View {...detailMotion(reduceMotion)} style={StyleSheet.absoluteFill}>
          {detail}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
