import { StyleSheet, Text, View } from 'react-native';

import { ClayButton } from '../../components/ClayButton.tsx';
import { space, type } from '../../theme/tokens.ts';
import { useAppearance } from '../../theme/useAppearance.ts';
import { sectionStyles } from './sectionStyles.ts';

/** What stands in for the next day until there is a routine. */
export function NoRoutinesSection({ onNewRoutine }: { onNewRoutine: () => void }) {
  const { palette } = useAppearance();

  return (
    <View
      accessibilityLabel="Next day"
      style={[sectionStyles.card, styles.card, { backgroundColor: palette.card }]}
    >
      <Text accessibilityRole="header" style={[type.title2, { color: palette.label }]}>
        No routines yet
      </Text>
      <Text style={[type.subheadline, styles.body, { color: palette.secondary }]}>
        Make one and Train shows which day is next.
      </Text>
      <ClayButton fit="pill" label="Make a routine" icon="plus" onPress={onNewRoutine} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingTop: space.xl },
  body: { marginTop: space.xs, marginBottom: space.lg, maxWidth: 300 },
});
