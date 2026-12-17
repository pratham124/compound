import { StyleSheet, Text, View } from 'react-native';

import { layout, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';

/** What a routine or day page shows while routines load, or when the link names one that isn't saved. */
export function MissingRoutine({ loading }: { loading: boolean }) {
  const { palette } = useAppearance();

  return (
    <View style={[styles.missing, { backgroundColor: palette.bg }]}>
      {loading ? null : (
        <>
          <Text accessibilityRole="header" style={[type.title2, { color: palette.label }]}>
            Routine not found
          </Text>
          <Text style={[type.body, { color: palette.secondary }]}>
            Go back to Train and choose another routine.
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  missing: { flex: 1, justifyContent: 'center', gap: space.md, padding: layout.screenMargin },
});
