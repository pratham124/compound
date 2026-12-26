import * as Haptics from 'expo-haptics';
import { StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';

import { layout, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { PressableScale } from './PressableScale.tsx';

const fill = {
  transitionProperty: 'backgroundColor',
  transitionDuration: 150,
  transitionTimingFunction: 'ease',
} as const;

const ink = {
  transitionProperty: 'color',
  transitionDuration: 150,
  transitionTimingFunction: 'ease',
} as const;

/** One choice in a group where a single one is picked, such as the exercise list's muscle filter. */
export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { palette } = useAppearance();

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      haptic="none"
      onPress={() => {
        if (!selected) {
          void Haptics.selectionAsync();
        }

        onPress();
      }}
    >
      <Animated.View
        style={[styles.chip, fill, { backgroundColor: selected ? palette.accent : palette.card }]}
      >
        <Animated.Text
          style={[type.subheadline, ink, { color: selected ? palette.onAccent : palette.label }]}
        >
          {label}
        </Animated.Text>
      </Animated.View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: layout.minTouch,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.capsule,
  },
});
