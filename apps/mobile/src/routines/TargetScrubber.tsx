import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  FadeOut,
  interpolate,
  interpolateColor,
  ReduceMotion,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { clayShadow, layout, numberVariant, press, radius, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { plural } from './routineRows.tsx';

type TargetScrubberProps = {
  label: string;
  /** Singular, for "1 set" and "3 sets". */
  unit: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
};

/** Width of one number on the strip; the strip snaps to it. */
export const SLOT = 46;
const PILL_HEIGHT = 40;
const TRACK_HEIGHT = 52;

/** Numbers drawn either side of the centre; re-windowing only runs once scrolling drifts half a window away. */
const WINDOW = 16;
const REWINDOW_MARGIN = 8;

const WHOLE_NUMBER = /^\d+$/;

// Matches RoutineEditor's card inset (2 * screenMargin + card padding 30 + Sets/Reps label 34 + gap 10) so Frame 0 matches onLayout.
const ESTIMATED_HORIZONTAL_INSET = layout.screenMargin * 2 + 74;
const easeOut = Easing.bezier(...press.easing);
const typedEntering = FadeIn.duration(120).easing(easeOut).reduceMotion(ReduceMotion.Never);
const typedExiting = FadeOut.duration(120).easing(easeOut).reduceMotion(ReduceMotion.Never);

/** A typed value as a target inside min..max, or null when it isn't a whole number. */
export function typedTarget(text: string, min: number, max: number): number | null {
  const trimmed = text.trim();

  return WHOLE_NUMBER.test(trimmed) ? Math.min(max, Math.max(min, Number(trimmed))) : null;
}

type ScrubberSlotProps = {
  number: number;
  min: number;
  pad: number;
  unit: string;
  scrollX: SharedValue<number>;
  reduceMotion: boolean;
  onAccent: string;
  secondary: string;
  onPick: (number: number) => void;
};

function ScrubberSlot({
  number,
  min,
  pad,
  unit,
  scrollX,
  reduceMotion,
  onAccent,
  secondary,
  onPick,
}: ScrubberSlotProps) {
  const slotCenter = (number - min) * SLOT;

  const animatedText = useAnimatedStyle(() => {
    const distance = Math.abs(scrollX.get() - slotCenter) / SLOT;
    const opacity = interpolate(distance, [0, 1], [1, 0.65], Extrapolation.CLAMP);
    const color = interpolateColor(Math.min(distance, 0.5), [0, 0.5], [onAccent, secondary]);

    if (reduceMotion) {
      return { opacity, color };
    }

    const scale = interpolate(distance, [0, 1], [1, 0.9], Extrapolation.CLAMP);

    return { opacity, color, transform: [{ scale }] };
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={plural(number, unit)}
      onPress={() => onPick(number)}
      style={[styles.slot, { left: pad + slotCenter }]}
    >
      <Animated.Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={1.4}
        style={[styles.slotLabel, animatedText]}
      >
        {number}
      </Animated.Text>
    </Pressable>
  );
}

/** A horizontal strip of numbers that scrolls with momentum and snaps one number under the accent pill. */
export function TargetScrubber({ label, unit, value, min, max, onChange }: TargetScrubberProps) {
  const { palette } = useAppearance();
  const reduceMotion = useReduceMotion();
  const strip = useRef<ScrollViewInstance>(null);
  const windowWidth = useWindowDimensions().width;

  const [width, setWidth] = useState(() =>
    Math.max(SLOT, windowWidth - ESTIMATED_HORIZONTAL_INSET),
  );

  const [centred, setCentred] = useState(value);
  const centredRef = useRef(value);
  const moving = useRef(false);
  const [typed, setTyped] = useState<string | null>(null);

  const snapPoint = useCallback((number: number) => (number - min) * SLOT, [min]);

  const atOffset = useCallback(
    (x: number) => Math.min(max, Math.max(min, min + Math.round(x / SLOT))),
    [min, max],
  );

  const scrollX = useSharedValue(snapPoint(value));
  const dragging = useSharedValue(false);
  const lastHapticSlot = useSharedValue(value);
  const windowCenter = useSharedValue(value);

  // iOS clamps an offset to what the content can scroll, so a remount, a rotation or a text-size change can leave
  // the strip between two numbers. Put it back on its number, without animating, whenever its size changes.
  function resnap() {
    if (!moving.current) {
      const target = snapPoint(centredRef.current);

      scrollX.set(target);
      strip.current?.scrollTo({ x: target, animated: false });
    }
  }

  useEffect(() => {
    if (!moving.current && value !== centredRef.current) {
      centredRef.current = value;
      setCentred(value);
      lastHapticSlot.set(value);
      windowCenter.set(value);
      scrollX.set(snapPoint(value));
      strip.current?.scrollTo({ x: snapPoint(value), animated: !reduceMotion });
    }
  }, [value, min, reduceMotion, snapPoint, scrollX, lastHapticSlot, windowCenter]);

  const beginDrag = useCallback(() => {
    moving.current = true;
    setTyped(null);
  }, []);

  const rewindow = useCallback((next: number) => {
    centredRef.current = next;
    setCentred(next);
  }, []);

  const settleAt = useCallback(
    (x: number) => {
      if (!moving.current) {
        return;
      }

      const next = atOffset(x);

      moving.current = false;
      centredRef.current = next;
      setCentred(next);
      windowCenter.set(next);
      lastHapticSlot.set(next);

      if (next !== value) {
        onChange(next);
      }
    },
    [atOffset, onChange, value, windowCenter, lastHapticSlot],
  );

  useAnimatedReaction(
    () => {
      if (!dragging.get()) {
        return null;
      }

      return Math.min(max, Math.max(min, min + Math.round(scrollX.get() / SLOT)));
    },
    (slot, previous) => {
      if (slot === null) {
        return;
      }

      if (slot !== lastHapticSlot.get()) {
        lastHapticSlot.set(slot);

        if (previous !== null) {
          scheduleOnRN(Haptics.selectionAsync);
        }
      }

      if (Math.abs(slot - windowCenter.get()) >= REWINDOW_MARGIN) {
        windowCenter.set(slot);
        scheduleOnRN(rewindow, slot);
      }
    },
  );

  const scrollHandler = useAnimatedScrollHandler({
    onBeginDrag: (event) => {
      const slot = Math.min(max, Math.max(min, min + Math.round(event.contentOffset.x / SLOT)));

      lastHapticSlot.set(slot);
      scrollX.set(event.contentOffset.x);
      dragging.set(true);
      scheduleOnRN(beginDrag);
    },
    onScroll: (event) => {
      scrollX.set(event.contentOffset.x);
    },
    onEndDrag: (event) => {
      const x = event.contentOffset.x;

      scrollX.set(x);

      // Only settle here when the release stopped right on a snap point; mid-slot slow releases let iOS's
      // snapToInterval finish and commit on momentum end instead of fighting the snap.
      if (Math.abs(event.velocity?.x ?? 0) < 0.01) {
        const nearest = Math.min(max, Math.max(min, min + Math.round(x / SLOT)));
        const onSnapPoint = Math.abs(x - (nearest - min) * SLOT) <= 0.5;

        if (onSnapPoint) {
          dragging.set(false);
          scheduleOnRN(settleAt, x);
        }
      }
    },
    onMomentumEnd: (event) => {
      scrollX.set(event.contentOffset.x);
      dragging.set(false);
      scheduleOnRN(settleAt, event.contentOffset.x);
    },
  });

  const pick = useCallback(
    (next: number) => {
      if (next === centredRef.current) {
        setTyped(String(value));

        return;
      }

      setTyped(null);
      moving.current = false;
      centredRef.current = next;
      setCentred(next);
      lastHapticSlot.set(next);
      windowCenter.set(next);
      scrollX.set(snapPoint(next));
      void Haptics.selectionAsync();
      strip.current?.scrollTo({ x: snapPoint(next), animated: !reduceMotion });

      if (next !== value) {
        onChange(next);
      }
    },
    [value, reduceMotion, onChange, snapPoint, scrollX, lastHapticSlot, windowCenter],
  );

  function step(next: number) {
    setTyped(null);
    void Haptics.selectionAsync();
    onChange(next);
  }

  // Submit is followed by blur; the first call closes the field, so only it commits.
  function commitTyped() {
    if (typed === null) {
      return;
    }

    setTyped(null);

    const next = typedTarget(typed, min, max);

    if (next !== null && next !== value) {
      onChange(next);
    }
  }

  const pad = Math.max(0, (width - SLOT) / 2);
  const first = Math.max(min, centred - WINDOW);
  const last = Math.min(max, centred + WINDOW);
  const shown = Array.from({ length: last - first + 1 }, (_, index) => first + index);

  return (
    <View
      accessible={typed === null}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityHint="Opens a number pad to type the value."
      accessibilityValue={{ min, max, now: value, text: plural(value, unit) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === 'increment') {
          step(Math.min(max, value + 1));
        } else if (nativeEvent.actionName === 'decrement') {
          step(Math.max(min, value - 1));
        } else if (nativeEvent.actionName === 'activate') {
          setTyped(String(value));
        }
      }}
      onLayout={({ nativeEvent }) => {
        const nextWidth = nativeEvent.layout.width;

        if (nextWidth > 0 && Math.abs(nextWidth - width) > 1) {
          setWidth(nextWidth);
        }

        resnap();
      }}
      style={[styles.track, { backgroundColor: palette.bg }]}
    >
      <View
        pointerEvents="none"
        style={[styles.pill, { backgroundColor: palette.accent, boxShadow: clayShadow(palette) }]}
      />
      <Animated.ScrollView
        ref={strip}
        testID={`${label} strip`}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={SLOT}
        decelerationRate="fast"
        scrollEventThrottle={16}
        contentOffset={{ x: snapPoint(value), y: 0 }}
        onContentSizeChange={resnap}
        contentContainerStyle={{ width: (max - min + 1) * SLOT + pad * 2 }}
        onScroll={scrollHandler}
      >
        {shown.map((number) => (
          <ScrubberSlot
            key={number}
            number={number}
            min={min}
            pad={pad}
            unit={unit}
            scrollX={scrollX}
            reduceMotion={reduceMotion}
            onAccent={palette.onAccent}
            secondary={palette.secondary}
            onPick={pick}
          />
        ))}
      </Animated.ScrollView>
      <View
        pointerEvents="none"
        style={[
          styles.fade,
          {
            left: 0,
            experimental_backgroundImage: `linear-gradient(to right, ${palette.bg}, ${palette.bg}00)`,
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.fade,
          {
            right: 0,
            experimental_backgroundImage: `linear-gradient(to left, ${palette.bg}, ${palette.bg}00)`,
          },
        ]}
      />
      {typed === null ? null : (
        <Animated.View entering={typedEntering} exiting={typedExiting} style={styles.typedWrap}>
          <TextInput
            accessibilityLabel={label}
            autoFocus
            selectTextOnFocus
            keyboardType="number-pad"
            returnKeyType="done"
            maxLength={String(max).length + 1}
            maxFontSizeMultiplier={1.4}
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={commitTyped}
            onBlur={commitTyped}
            style={[
              styles.current,
              styles.typed,
              { color: palette.onAccent, backgroundColor: palette.accent },
            ]}
          />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: TRACK_HEIGHT,
    borderRadius: radius.field,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  pill: {
    position: 'absolute',
    alignSelf: 'center',
    width: SLOT,
    height: PILL_HEIGHT,
    borderRadius: 13,
  },
  slot: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: SLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotLabel: { ...type.title2, fontSize: 20, lineHeight: 24, fontVariant: numberVariant },
  current: { ...type.title2, fontSize: 20, lineHeight: 24, fontVariant: numberVariant },
  fade: { position: 'absolute', top: 0, bottom: 0, width: '22%' },
  typedWrap: { position: 'absolute', alignSelf: 'center' },
  typed: {
    minWidth: SLOT + 18,
    height: PILL_HEIGHT,
    borderRadius: 13,
    textAlign: 'center',
    paddingVertical: 0,
    paddingHorizontal: 6,
  },
});
