import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import Animated, { cubicBezier } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { clayShadow, layout, motion, press, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { PressableScale } from './PressableScale.tsx';
import { SHEET_BUTTON_SIZE } from './SheetCloseButton.tsx';

/** Glyphs from the New routine mockup, on a 24-point grid. */
export const GLYPH = {
  plus: 'M12 5.5v13M5.5 12h13',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  play: 'M8.5 6l9 6-9 6z',
} as const;

type Glyph = keyof typeof GLYPH;

const busyFade = {
  transitionProperty: 'opacity',
  transitionDuration: motion.busyMs,
  transitionTimingFunction: cubicBezier(...press.easing),
} as const;

function Icon({ glyph, colour, size }: { glyph: Glyph; colour: string; size: number }) {
  return (
    <Svg
      testID={`glyph-${glyph}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessible={false}
    >
      <Path
        d={GLYPH[glyph]}
        fill="none"
        stroke={colour}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

type ClayButtonProps = {
  /** `pill` hugs its label, `block` fills the width, `round` is a 64pt circle holding only the icon. */
  fit: 'pill' | 'block' | 'round';
  label: string;
  icon?: Glyph;
  /** Where the icon sits beside the label. */
  iconSide?: 'leading' | 'trailing';
  disabled?: boolean;
  /** Shows a spinner in place of the content and ignores presses, keeping the accent so it doesn't look switched off. */
  busy?: boolean;
  onPress: () => void;
};

/** The accent "clay" button from the mockup: a soft top highlight, a bottom shade and an accent drop shadow. */
export function ClayButton({
  fit,
  label,
  icon,
  iconSide = 'leading',
  disabled = false,
  busy = false,
  onPress,
}: ClayButtonProps) {
  const { palette } = useAppearance();
  const muted = disabled && !busy;
  const colour = muted ? palette.secondary : palette.onAccent;

  const glyph =
    icon === undefined ? null : (
      <Icon glyph={icon} colour={colour} size={fit === 'round' ? 26 : 20} />
    );

  const surface = muted
    ? { backgroundColor: palette.separatorStrong }
    : { backgroundColor: palette.accent, boxShadow: clayShadow(palette) };

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={[styles.base, styles[fit], surface]}
    >
      <Animated.View style={[styles.content, { opacity: busy ? 0 : 1 }, busyFade]}>
        {fit === 'round' ? (
          glyph
        ) : (
          <>
            {iconSide === 'leading' ? glyph : null}
            <Text numberOfLines={1} style={[type.body, styles.label, { color: colour }]}>
              {label}
            </Text>
            {iconSide === 'trailing' ? glyph : null}
          </>
        )}
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[styles.spinner, { opacity: busy ? 1 : 0 }, busyFade]}
      >
        <ActivityIndicator color={colour} />
      </Animated.View>
    </PressableScale>
  );
}

type CircleButtonProps = {
  label: string;
  icon: Glyph;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
};

/** The clay confirm button for the top bar of a full-screen step, sized to sit beside `SheetCloseButton`. */
export function CircleButton({
  label,
  icon,
  busy = false,
  disabled = false,
  onPress,
}: CircleButtonProps) {
  const { palette } = useAppearance();
  const muted = disabled && !busy;
  const colour = muted ? palette.secondary : palette.onAccent;

  const surface = muted
    ? { backgroundColor: palette.separatorStrong }
    : { backgroundColor: palette.accent, boxShadow: clayShadow(palette) };

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      hitSlop={(layout.minTouch - SHEET_BUTTON_SIZE) / 2}
      pressedScale={press.iconScale}
      onPress={onPress}
      style={[styles.circle, surface]}
    >
      <Animated.View style={[{ opacity: busy ? 0 : 1 }, busyFade]}>
        <Icon glyph={icon} colour={colour} size={18} />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[styles.spinner, { opacity: busy ? 1 : 0 }, busyFade]}
      >
        <ActivityIndicator color={colour} />
      </Animated.View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', borderRadius: radius.capsule },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  pill: { alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: 22 },
  block: { alignSelf: 'stretch', minHeight: 54, paddingHorizontal: space.xl },
  round: { width: 64, height: 64 },
  label: { fontWeight: '600', flexShrink: 1 },
  circle: {
    width: SHEET_BUTTON_SIZE,
    height: SHEET_BUTTON_SIZE,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spinner: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
