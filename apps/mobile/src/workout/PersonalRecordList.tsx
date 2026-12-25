import type { Exercise } from '@compound/contracts';
import { memo, useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ListRenderItemInfo,
} from 'react-native';

import { chatButton, layout, radius, space, type, type Palette } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { ROW_INSET } from '../components/LinkRow.tsx';
import { PersonalRecordRow } from './PersonalRecordRow.tsx';
import type { PersonalRecords } from './personalRecords.ts';
import { recordListRows, type RecordRow } from './recordRows.ts';
import { NO_RECORDS_TEXT } from './trainSections/PersonalRecordsSection.tsx';
import type { WeightUnit } from './workout.ts';

const rowKey = (row: RecordRow) => row.exerciseId;

const RecordListItem = memo(function RecordListItem({
  row,
  first,
  last,
  stacked,
  palette,
  onOpen,
}: {
  row: RecordRow;
  first: boolean;
  last: boolean;
  stacked: boolean;
  palette: Palette;
  onOpen: (id: Exercise['id']) => void;
}) {
  return (
    <View
      style={[
        first ? styles.groupFirst : null,
        last ? styles.groupLast : null,
        { backgroundColor: palette.card },
      ]}
    >
      {first ? null : <View style={[styles.separator, { backgroundColor: palette.separator }]} />}
      <PersonalRecordRow row={row} stacked={stacked} palette={palette} onOpen={onOpen} />
    </View>
  );
});

type PersonalRecordListProps = {
  records: PersonalRecords;
  unit: WeightUnit;
  onOpen: (id: Exercise['id']) => void;
};

/** Every exercise's heaviest set, by name, with a search field (the mockup's Personal records screen). */
export function PersonalRecordList({ records, unit, onOpen }: PersonalRecordListProps) {
  const { palette } = useAppearance();
  const [query, setQuery] = useState('');
  const stacked = useWindowDimensions().fontScale >= layout.largerTextFrom;
  const catalogue = useCatalogue();

  const rows = useMemo(
    () => recordListRows({ records, catalogue, unit, query }),
    [records, catalogue, unit, query],
  );

  const renderRow = useCallback(
    ({ item, index }: ListRenderItemInfo<RecordRow>) => (
      <RecordListItem
        row={item}
        first={index === 0}
        last={index === rows.length - 1}
        stacked={stacked}
        palette={palette}
        onOpen={onOpen}
      />
    ),
    [onOpen, palette, rows.length, stacked],
  );

  return (
    <FlatList
      style={{ backgroundColor: palette.bg }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      data={rows}
      renderItem={renderRow}
      keyExtractor={rowKey}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[type.largeTitle, { color: palette.label }]}>
            Personal records
          </Text>
          {records.size === 0 ? null : (
            <TextInput
              accessibilityLabel="Search exercises"
              placeholder="Search exercises"
              placeholderTextColor={palette.secondary}
              value={query}
              onChangeText={setQuery}
              autoCorrect={false}
              autoCapitalize="none"
              clearButtonMode="while-editing"
              returnKeyType="search"
              style={[
                type.body,
                styles.search,
                { backgroundColor: palette.card, color: palette.label },
              ]}
            />
          )}
        </View>
      }
      ListEmptyComponent={
        <View style={[styles.empty, { backgroundColor: palette.card }]}>
          <Text style={[type.subheadline, { color: palette.secondary }]}>
            {records.size === 0 ? NO_RECORDS_TEXT : 'No records for that name.'}
          </Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.xxl,
    paddingBottom: chatButton.touch + space.xxl,
  },
  header: { gap: space.md, paddingBottom: space.md },
  search: {
    minHeight: layout.minTouch,
    borderRadius: radius.capsule,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  // One virtualised item per row, drawn to look like the `RowCard` that Train's group uses.
  groupFirst: {
    paddingTop: space.xs,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  groupLast: {
    paddingBottom: space.xs,
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
  },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: ROW_INSET },
  empty: { borderRadius: radius.card, padding: space.lg },
});
