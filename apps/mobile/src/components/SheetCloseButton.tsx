import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { glassEdge, layout, press, radius } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { GlassIconButton, hasLiquidGlass } from './GlassIconButton.tsx';
import { PressableScale, type GlyphPress } from './PressableScale.tsx';

/** Size of every round glass button at the top of a sheet or full-screen step. */
export const SHEET_BUTTON_SIZE = 36;
const GLYPH_SIZE = 14;
const SLOP = (layout.minTouch - SHEET_BUTTON_SIZE) / 2;

function SheetGlyph({ path, weight = 1.8 }: { path: string; weight?: number | undefined }) {
  const { palette } = useAppearance();

  return (
    <Svg width={GLYPH_SIZE} height={GLYPH_SIZE} viewBox="0 0 12 12" accessible={false}>
      <Path
        d={path}
        fill="none"
        stroke={palette.label}
        strokeWidth={weight}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SheetGlassButton({
  label,
  path,
  glyphPress,
  onPress,
}: {
  label: string;
  path: string;
  glyphPress: GlyphPress;
  onPress: () => void;
}) {
  return (
    <GlassIconButton
      label={label}
      diameter={SHEET_BUTTON_SIZE}
      depth="edge"
      glyphPress={glyphPress}
      onPress={onPress}
      glyph={<SheetGlyph path={path} />}
    />
  );
}

/** The round glass close button at the top right of a sheet, the way current iOS sheets close. */
export function SheetCloseButton({
  label = 'Close',
  onPress,
}: {
  label?: string;
  onPress: () => void;
}) {
  return (
    <SheetGlassButton
      label={label}
      path="M1.5 1.5l9 9M10.5 1.5l-9 9"
      glyphPress={press.glyph.close}
      onPress={onPress}
    />
  );
}

const BACK_PATH = 'M8 1.5L3.5 6 8 10.5';

/** The same glass button pointing back, for the top left of a step that has a step before it. */
export function SheetBackButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <SheetGlassButton
      label={label}
      path={BACK_PATH}
      glyphPress={press.glyph.back}
      onPress={onPress}
    />
  );
}

// Sits in a native stack header (`headerLeft` / `headerRight`), where iOS already wraps custom buttons in system Liquid Glass.
function NativeHeaderButton({
  label,
  path,
  weight,
  glyphPress,
  onPress,
}: {
  label: string;
  path: string;
  weight?: number;
  glyphPress: GlyphPress;
  onPress: () => void;
}) {
  const { palette } = useAppearance();
  const liquid = hasLiquidGlass();

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={SLOP}
      pressedScale={press.iconScale}
      glyphPress={glyphPress}
      onPress={onPress}
      style={[
        styles.nativeHeaderButton,
        liquid ? null : { backgroundColor: palette.glass, boxShadow: glassEdge(palette) },
      ]}
    >
      <SheetGlyph path={path} weight={weight} />
    </PressableScale>
  );
}

/** Three dots in a native stack header, opening a menu of what can be done with the page. */
export function HeaderMenuButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <NativeHeaderButton
      label={label}
      path="M1.6 6h.01M6 6h.01M10.4 6h.01"
      weight={2.6}
      glyphPress={press.glyph.menu}
      onPress={onPress}
    />
  );
}

/** Native stack header back button for modal screens that don't get a system back chevron. */
export function HeaderBackButton({
  label = 'Back',
  onPress,
}: {
  label?: string;
  onPress: () => void;
}) {
  return (
    <NativeHeaderButton
      label={label}
      path={BACK_PATH}
      glyphPress={press.glyph.back}
      onPress={onPress}
    />
  );
}

/** An empty slot the size of a sheet button, so a centred title stays centred. */
export function SheetButtonSpacer() {
  return <View style={styles.spacer} />;
}

const styles = StyleSheet.create({
  nativeHeaderButton: {
    width: SHEET_BUTTON_SIZE,
    height: SHEET_BUTTON_SIZE,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spacer: { width: SHEET_BUTTON_SIZE, height: SHEET_BUTTON_SIZE },
});
