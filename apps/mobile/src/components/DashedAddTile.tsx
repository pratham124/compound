import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { GLYPH } from './ClayButton.tsx';
import { PressableScale } from './PressableScale.tsx';

/** The dashed tile that adds something to the list above it: an exercise to a day, a day to a routine, a routine. */
export function DashedAddTile({
  label,
  disabled = false,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { palette } = useAppearance();
  const colour = disabled ? palette.secondary : palette.accent;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.tile, { borderColor: palette.separatorStrong }]}
    >
      <View style={[styles.blob, { backgroundColor: palette.accentSoft }]}>
        <Svg width={16} height={16} viewBox="0 0 24 24" accessible={false}>
          <Path
            d={GLYPH.plus}
            fill="none"
            stroke={colour}
            strokeWidth={2.6}
            strokeLinecap="round"
          />
        </Svg>
      </View>
      <Text style={[type.body, styles.label, { color: colour }]}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  tile: {
    minHeight: 56,
    borderRadius: 22,
    borderWidth: 2,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  blob: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1, fontWeight: '600' },
});
