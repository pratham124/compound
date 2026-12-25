import type { Exercise } from '@compound/contracts';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { LinkRow, ROW_INSET, RowCard } from '../../components/LinkRow.tsx';
import { useCatalogue } from '../../exercises/CustomExercisesProvider.tsx';
import { layout, space, type } from '../../theme/tokens.ts';
import { useAppearance } from '../../theme/useAppearance.ts';
import { PersonalRecordRow } from '../PersonalRecordRow.tsx';
import type { PersonalRecords } from '../personalRecords.ts';
import { latestRecordRows } from '../recordRows.ts';
import type { WeightUnit } from '../workout.ts';
import { sectionStyles } from './sectionStyles.ts';

export const NO_RECORDS_TEXT = 'No records yet. Finish a workout to set one.';

type PersonalRecordsSectionProps = {
  records: PersonalRecords;
  unit: WeightUnit;
  onOpenRecord: (id: Exercise['id']) => void;
  onSeeAll: () => void;
};

export function PersonalRecordsSection({
  records,
  unit,
  onOpenRecord,
  onSeeAll,
}: PersonalRecordsSectionProps) {
  const { palette } = useAppearance();
  const stacked = useWindowDimensions().fontScale >= layout.largerTextFrom;
  const catalogue = useCatalogue();
  const rows = latestRecordRows({ records, catalogue, unit });

  return (
    <View accessibilityLabel="Personal records" style={sectionStyles.section}>
      <Text
        accessibilityRole="header"
        style={[type.subheadline, sectionStyles.groupHeading, { color: palette.secondary }]}
      >
        Personal records
      </Text>
      <RowCard>
        {rows.length === 0
          ? [
              <Text
                key="empty"
                style={[type.subheadline, styles.empty, { color: palette.secondary }]}
              >
                {NO_RECORDS_TEXT}
              </Text>,
            ]
          : [
              ...rows.map((row) => (
                <PersonalRecordRow
                  key={row.exerciseId}
                  row={row}
                  stacked={stacked}
                  palette={palette}
                  onOpen={onOpenRecord}
                />
              )),
              <LinkRow
                key="see-all"
                title="See all records"
                accessibilityLabel="See all records"
                tone="accent"
                onPress={onSeeAll}
              />,
            ]}
      </RowCard>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { paddingHorizontal: ROW_INSET, paddingVertical: space.md },
});
