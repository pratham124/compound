import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { PressableScale } from '../components/PressableScale.tsx';
import { layout, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';

const DOT_X = [5, 12, 19];

type ExerciseHeaderProps = {
  name: string;
  /** Null when the exercise isn't in the catalogue, so there is nothing to say about it. */
  equipment: string | null;
  /** What opening its page does. Null when the exercise isn't in the catalogue, so its name is plain text. */
  openHint: string | null;
  disabled: boolean;
  onOpen: () => void;
  onOpenMenu: () => void;
};

export function ExerciseHeader({
  name,
  equipment,
  openHint,
  disabled,
  onOpen,
  onOpenMenu,
}: ExerciseHeaderProps) {
  const { palette } = useAppearance();

  return (
    <View style={styles.header}>
      <View style={styles.heading}>
        {openHint === null ? (
          <Text accessibilityRole="header" style={[type.headline, { color: palette.label }]}>
            {name}
          </Text>
        ) : (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={name}
            accessibilityHint={openHint}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={onOpen}
            style={styles.name}
          >
            <Text accessibilityRole="header" style={[type.headline, { color: palette.label }]}>
              {name}
            </Text>
          </PressableScale>
        )}
        {equipment === null ? null : (
          <Text style={[type.footnote, { color: palette.secondary }]}>{equipment}</Text>
        )}
      </View>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`More for ${name}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onOpenMenu}
        style={styles.more}
      >
        <Svg width={22} height={22} viewBox="0 0 24 24" accessible={false}>
          {DOT_X.map((cx) => (
            <Circle key={cx} cx={cx} cy={12} r={1.7} fill={palette.secondary} />
          ))}
        </Svg>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  heading: { flex: 1 },
  name: { minHeight: layout.minTouch, justifyContent: 'center' },
  more: {
    marginRight: -10,
    width: layout.minTouch,
    minHeight: layout.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
