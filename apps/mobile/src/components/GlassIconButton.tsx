import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { StyleSheet, View, type AccessibilityValue } from 'react-native';

import { glassEdge, glassShadow, layout, press, radius, space } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { PressableScale, type GlyphPress } from './PressableScale.tsx';

// expo-glass-effect's ESM re-exports are non-configurable getters; routing through a plain object lets tests spy on either check without module mocking.
export const liquidGlassSupport = {
  isLiquidGlassAvailable: () => isLiquidGlassAvailable(),
  isGlassEffectAPIAvailable: () => isGlassEffectAPIAvailable(),
};

// Some iOS 26 betas report Liquid Glass but lack the API and crash on GlassView (expo/expo#40911), so both must agree.
export function hasLiquidGlass(): boolean {
  return (
    liquidGlassSupport.isLiquidGlassAvailable() && liquidGlassSupport.isGlassEffectAPIAvailable()
  );
}

type GlassButtonProps = {
  label: string;
  children: ReactNode;
  onPress: () => void;
  /** Width and height of a circle; height of a capsule, which grows horizontally to fit its content. */
  diameter: number;
  fit?: 'circle' | 'capsule';
  /**
   * `lift` for a button that floats over a scrolling page (tab headers), `edge` for one that sits in a
   * sheet's own top bar. Only the simulated glass uses it; Liquid Glass draws its own depth.
   */
  depth: 'lift' | 'edge';
  glyphPress?: GlyphPress | undefined;
  accessibilityValue?: AccessibilityValue | undefined;
};

/** A glass button: the system's Liquid Glass where the phone has it, the simulated glass everywhere else. */
export function GlassButton({
  label,
  children,
  onPress,
  diameter,
  fit = 'circle',
  depth,
  glyphPress,
  accessibilityValue,
}: GlassButtonProps) {
  const { palette, scheme } = useAppearance();
  const capsule = fit === 'capsule';
  const slop = Math.max(0, (layout.minTouch - diameter) / 2);
  const liquid = hasLiquidGlass();
  const shrink = capsule ? styles.shrink : null;

  const frame = capsule
    ? { minHeight: diameter, paddingHorizontal: space.md, borderRadius: radius.capsule }
    : { width: diameter, height: diameter, borderRadius: diameter / 2 };

  const fallback = {
    backgroundColor: palette.glass,
    boxShadow: depth === 'lift' ? glassShadow(palette) : glassEdge(palette),
  };

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={accessibilityValue}
      hitSlop={slop}
      pressedScale={press.iconScale}
      glyphPress={glyphPress}
      pressableStyle={shrink}
      style={shrink}
      renderShell={(content) =>
        liquid ? (
          // Passing glassEffectStyle explicitly ensures Expo's native setter creates the UIGlassEffect before layout.
          <GlassView
            testID="glass-surface"
            glassEffectStyle="regular"
            isInteractive
            colorScheme={scheme}
            style={[styles.shell, frame, shrink]}
          >
            {content}
          </GlassView>
        ) : (
          <View testID="glass-fallback" style={[styles.shell, frame, shrink, fallback]}>
            {content}
          </View>
        )
      }
      onPress={onPress}
    >
      {capsule ? <View style={styles.capsuleContent}>{children}</View> : children}
    </PressableScale>
  );
}

type GlassIconButtonProps = Omit<GlassButtonProps, 'fit' | 'children'> & { glyph: ReactNode };

/** The round glass icon button used across tab headers (search, profile) and sheet top bars (close, back). */
export function GlassIconButton({ glyph, ...button }: GlassIconButtonProps) {
  return (
    <GlassButton {...button} fit="circle">
      {glyph}
    </GlassButton>
  );
}

const styles = StyleSheet.create({
  shell: { alignItems: 'center', justifyContent: 'center' },
  shrink: { flexShrink: 1 },
  capsuleContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flexShrink: 1,
  },
});
