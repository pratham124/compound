import { StyleSheet, Text, View } from 'react-native';

import { ROW_INSET, RowCard } from '../../components/LinkRow.tsx';
import { space, type } from '../../theme/tokens.ts';
import { useAppearance } from '../../theme/useAppearance.ts';
import { sectionStyles } from './sectionStyles.ts';

export function PersonalRecordsSection() {
  const { palette } = useAppearance();

  return (
    <View accessibilityLabel="Personal records" style={sectionStyles.section}>
      <Text
        accessibilityRole="header"
        style={[type.subheadline, sectionStyles.groupHeading, { color: palette.secondary }]}
      >
        Personal records
      </Text>
      <RowCard>
        <Text style={[type.subheadline, styles.empty, { color: palette.secondary }]}>
          Personal records aren't tracked yet.
        </Text>
      </RowCard>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { paddingHorizontal: ROW_INSET, paddingVertical: space.md },
});
