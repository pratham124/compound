import { StyleSheet, Text } from 'react-native';

import { space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';

/** The small grey heading over a list group (`.gh` in the mockup). */
export function GroupHeading({ children }: { children: string }) {
  const { palette } = useAppearance();

  return (
    <Text
      accessibilityRole="header"
      style={[type.footnote, styles.heading, { color: palette.secondary }]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: space.lg },
});
