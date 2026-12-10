import { useEffect } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { SheetCloseButton } from '../components/SheetCloseButton.tsx';
import { layout, motion, numberVariant, radius, sheet, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { lastTimeButton, lastTimeSet, type LastTime } from './lastTime.ts';
import type { WeightUnit } from './workout.ts';

const EASE_SHEET = Easing.bezier(...motion.sheetEasing);
const DISMISS_SHARE = 0.4;

// Where a flick would come to rest if it kept decelerating, so a quick short swipe closes the sheet.
function projected(velocity: number) {
  'worklet';
  const rate = 0.998;

  return ((velocity / 1000) * rate) / (1 - rate);
}

// Dragging up past the top resists instead of stopping dead.
function rubberband(overshoot: number, size: number) {
  'worklet';

  if (size <= 0) {
    return 0;
  }

  const give = 0.55;

  return (overshoot * size * give) / (size + give * Math.abs(overshoot));
}

type LastTimeSheetProps = {
  exerciseName: string;
  lastTime: LastTime;
  unit: WeightUnit;
  onClose: () => void;
};

/** Every set from last time for one exercise, in a bottom sheet over the logger. Mounted while open; `onClose` fires once it has left. */
export function LastTimeSheet({ exerciseName, lastTime, unit, onClose }: LastTimeSheetProps) {
  const { palette } = useAppearance();
  const reduceMotion = useReduceMotion();
  const insets = useSafeAreaInsets();
  const shown = useSharedValue(0);
  const drag = useSharedValue(0);
  const dragStart = useSharedValue(0);
  const height = useSharedValue(0);
  const leaving = useSharedValue(false);
  const title = lastTimeButton(lastTime).text;

  useEffect(() => {
    shown.set(withTiming(1, { duration: motion.sheetEnterMs, easing: EASE_SHEET }));
  }, [shown]);

  function close() {
    'worklet';

    if (leaving.get()) {
      return;
    }

    leaving.set(true);
    shown.set(withTiming(0, { duration: motion.sheetExitMs, easing: EASE_SHEET }, (finished) => {
      if (finished === true) {
        scheduleOnRN(onClose);
      }
    }));
  }

  const pan = usePanGesture({
    testID: 'last-workout-sheet-pan',
    activeOffsetY: [-10, 10],
    onActivate: () => {
      'worklet';
      cancelAnimation(drag);
      dragStart.set(drag.get());
    },
    onUpdate: (event) => {
      'worklet';
      const next = dragStart.get() + event.translationY;

      drag.set(next >= 0 ? next : rubberband(next, height.get()));
    },
    onDeactivate: (event) => {
      'worklet';

      if (!event.canceled && height.get() > 0 && drag.get() + projected(event.velocityY) > height.get() * DISMISS_SHARE) {
        close();

        return;
      }

      drag.set(withSpring(0, { duration: 300, dampingRatio: 0.8, velocity: event.velocityY }));
    },
  });

  const sheetStyle = useAnimatedStyle(() => reduceMotion
    ? { opacity: shown.get(), transform: [{ translateY: drag.get() }] }
    : { opacity: 1, transform: [{ translateY: `${(1 - shown.get()) * 100}%` }, { translateY: drag.get() }] });

  const scrimStyle = useAnimatedStyle(() => {
    const size = height.get();
    const pulled = size > 0 ? Math.min(1, Math.max(0, drag.get() / size)) : 0;

    return { opacity: shown.get() * (1 - pulled) };
  });

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => close()}>
      <GestureHandlerRootView style={styles.fill}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: sheet.scrim }, scrimStyle]}>
          <Pressable testID="last-workout-scrim" accessible={false} importantForAccessibility="no" onPress={() => close()} style={styles.fill} />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          onAccessibilityEscape={() => close()}
          onLayout={(event) => height.set(event.nativeEvent.layout.height)}
          style={[styles.sheet, { backgroundColor: palette.bg, paddingBottom: insets.bottom + space.xxl }, sheetStyle]}
        >
          <GestureDetector gesture={pan}>
            <View collapsable={false}>
              <View style={[styles.grabber, { backgroundColor: palette.separatorStrong }]} />
              <View style={styles.header}>
                <View style={styles.heading}>
                  <Text accessibilityRole="header" style={[type.headline, { color: palette.label }]}>{title}</Text>
                  <Text style={[type.footnote, { color: palette.secondary }]}>{exerciseName}</Text>
                </View>
                <SheetCloseButton onPress={() => close()} />
              </View>
            </View>
          </GestureDetector>
          <ScrollView bounces={false}>
            {lastTime.sets.map((set, index) => {
              const shownSet = lastTimeSet(set, unit);

              return (
                <View
                  key={`${set.id}-${index}`}
                  accessible
                  accessibilityLabel={`Set ${index + 1}, ${shownSet.spoken}`}
                  style={[styles.row, index > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.separator } : null]}
                >
                  <Text style={[type.body, styles.setNumber, { color: palette.secondary }]}>{index + 1}</Text>
                  <Text style={[type.body, styles.setValue, { color: palette.label }]}>{shownSet.text}</Text>
                </View>
              );
            })}
          </ScrollView>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: sheet.maxHeight,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 6,
    paddingHorizontal: layout.screenMargin,
    boxShadow: '0 -4px 24px rgba(0,0,0,0.18)',
  },
  grabber: { alignSelf: 'center', width: sheet.grabberWidth, height: sheet.grabberHeight, borderRadius: radius.capsule, marginBottom: 6 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: layout.minTouch, paddingBottom: space.sm },
  heading: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: layout.minTouch, gap: space.md },
  setNumber: { width: 30, fontWeight: '600', fontVariant: numberVariant },
  setValue: { flex: 1, fontVariant: numberVariant },
});
