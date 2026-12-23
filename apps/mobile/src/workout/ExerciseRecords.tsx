import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { chatButton, layout, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import type { ExerciseRecords as Records } from './personalRecords.ts';
import { exerciseRecordRows, mostRepsRow, type RepRow } from './recordRows.ts';
import { NO_RECORDS_TEXT } from './trainSections/PersonalRecordsSection.tsx';
import type { WeightUnit } from './workout.ts';

type ExerciseRecordsProps = { name: string; records: Records | undefined; unit: WeightUnit };

/** One exercise's most reps with no added weight, then its heaviest weight at each rep count from 1 to 12, each shown only when it has one. */
export function ExerciseRecords({ name, records, unit }: ExerciseRecordsProps) {
  const { palette } = useAppearance();
  const stacked = useWindowDimensions().fontScale >= layout.largerTextFrom;
  const mostReps = mostRepsRow({ records });
  const repRows = exerciseRecordRows({ records, unit });

  return (
    <ScrollView
      style={{ backgroundColor: palette.bg }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <Text accessibilityRole="header" style={[type.largeTitle, { color: palette.label }]}>
        {name}
      </Text>
      {records === undefined ? (
        <Text style={[type.subheadline, { color: palette.secondary }]}>{NO_RECORDS_TEXT}</Text>
      ) : null}
      {mostReps === null ? null : (
        <View style={[styles.group, { backgroundColor: palette.card }]}>
          <View
            accessible
            accessibilityLabel={mostReps.spoken}
            style={[styles.mostReps, stacked ? styles.mostRepsStacked : null]}
          >
            <Text style={[type.body, styles.mostRepsLabel, { color: palette.label }]}>
              Most reps
            </Text>
            <View style={stacked ? null : styles.mostRepsValue}>
              <Text style={[type.body, styles.strong, styles.number, { color: palette.label }]}>
                {mostReps.value}
              </Text>
              <Text style={[type.subheadline, { color: palette.secondary }]}>{mostReps.date}</Text>
            </View>
          </View>
        </View>
      )}
      {repRows.length === 0 ? null : (
        <View style={styles.block}>
          <Text
            accessibilityRole="header"
            style={[type.footnote, styles.note, { color: palette.secondary }]}
          >
            Records by reps
          </Text>
          <View style={[styles.group, { backgroundColor: palette.card }]}>
            <View
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              style={[styles.tableRow, styles.tableHead]}
            >
              <Text
                style={[
                  type.caption,
                  stacked ? styles.repsColumnStacked : styles.repsColumn,
                  { color: palette.secondary },
                ]}
              >
                Reps
              </Text>
              <Text style={[type.caption, styles.weightColumn, { color: palette.secondary }]}>
                Heaviest
              </Text>
              {stacked ? null : (
                <Text style={[type.caption, { color: palette.secondary }]}>Date</Text>
              )}
            </View>
            {repRows.map((row) => (
              <RepRecordRow key={row.reps} row={row} stacked={stacked} />
            ))}
          </View>
        </View>
      )}
    </ScrollView>
  );
}

/** At larger text sizes the date goes under the weight, so a long date can't squeeze the weight into wrapping. */
function RepRecordRow({ row: { reps, record }, stacked }: { row: RepRow; stacked: boolean }) {
  const { palette } = useAppearance();
  const repsLabel = reps === 1 ? '1 rep' : `${reps} reps`;

  const weight =
    record === null ? (
      <Text style={[type.body, { color: palette.secondary }]}>—</Text>
    ) : (
      <Text style={[type.body, styles.strong, styles.number, { color: palette.label }]}>
        {record.weight}
      </Text>
    );

  const date = (
    <Text style={[type.subheadline, { color: palette.secondary }]}>
      {record === null ? 'No record yet' : record.date}
    </Text>
  );

  return (
    <View
      accessible
      accessibilityLabel={`${repsLabel}, ${record?.spoken ?? 'no record yet'}`}
      style={styles.tableRow}
    >
      <Text
        style={[
          type.body,
          stacked ? styles.repsColumnStacked : styles.repsColumn,
          styles.number,
          { color: palette.label },
        ]}
      >
        {reps}
      </Text>
      {stacked ? (
        <View style={styles.weightColumn}>
          {weight}
          {date}
        </View>
      ) : (
        <>
          <View style={styles.weightColumn}>{weight}</View>
          {date}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: space.lg,
    padding: layout.screenMargin,
    paddingTop: space.xxl,
    paddingBottom: chatButton.touch + space.xxl,
  },
  block: { gap: 6 },
  mostReps: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: layout.minTouch,
    paddingHorizontal: space.sm,
    paddingVertical: 10,
  },
  mostRepsStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xxs },
  mostRepsLabel: { flexShrink: 1, marginRight: 'auto' },
  mostRepsValue: { alignItems: 'flex-end' },
  group: { borderRadius: radius.card, padding: space.sm },
  note: { paddingHorizontal: space.lg },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
    minHeight: layout.minTouch,
    paddingHorizontal: space.sm,
    paddingVertical: 10,
  },
  tableHead: { minHeight: 0, paddingBottom: space.xs },
  repsColumn: { width: 52 },
  repsColumnStacked: { width: 88 },
  weightColumn: { flex: 1, minWidth: 0 },
  strong: { fontWeight: '600' },
  number: { fontVariant: ['tabular-nums'] },
});
