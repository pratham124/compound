import { StyleSheet, Text } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { PressableScale } from '../components/PressableScale.tsx';
import { press, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { lastTimeButton, type LastTime } from './lastTime.ts';

const ICON_SIZE = 15;
const HIT_SLOP = { top: 10, bottom: 10, left: 8, right: 12 } as const;

type LastTimeButtonProps = {
  lastTime: LastTime;
  disabled: boolean;
  onPress: () => void;
};

/** Small "ⓘ Last time · Tue 3 Nov" button under an exercise's name; opens the sheet with every set from last time. */
export function LastTimeButton({ lastTime, disabled, onPress }: LastTimeButtonProps) {
  const { palette } = useAppearance();
  const { text, spoken } = lastTimeButton(lastTime);

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={HIT_SLOP}
      pressRetentionOffset={8}
      pressedScale={press.scale}
      onPress={onPress}
      style={styles.button}
    >
      <Svg
        width={ICON_SIZE}
        height={ICON_SIZE}
        viewBox="0 0 24 24"
        accessible={false}
        style={styles.icon}
      >
        <Circle cx={12} cy={12} r={9.5} fill="none" stroke={palette.accent} strokeWidth={1.8} />
        <Circle cx={12} cy={8.2} r={1.1} fill={palette.accent} />
        <Path
          d="M12 11.5v5"
          fill="none"
          stroke={palette.accent}
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      </Svg>
      <Text style={[type.footnote, styles.label, { color: palette.accent }]}>{text}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: space.xs,
    marginTop: 2,
  },
  icon: { flexShrink: 0 },
  label: { flexShrink: 1, fontWeight: '500' },
});
