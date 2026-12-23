import type { Exercise } from '@compound/contracts';
import { memo, useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Chevron, ROW_INSET } from '../components/LinkRow.tsx';
import { PressableScale } from '../components/PressableScale.tsx';
import { numberVariant, space, type, type Palette } from '../theme/tokens.ts';
import type { RecordRow } from './recordRows.ts';

/** An exercise's record as a `RowCard` row (`prRow` in the mockup, blob-free per DESIGN.md). At larger text sizes the weight drops under the name. */
export const PersonalRecordRow = memo(function PersonalRecordRow({
  row,
  stacked,
  palette,
  onOpen,
}: {
  row: RecordRow;
  stacked: boolean;
  palette: Palette;
  onOpen: (id: Exercise['id']) => void;
}) {
  const open = useCallback(() => onOpen(row.exerciseId), [onOpen, row.exerciseId]);

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={row.spoken}
      onPress={open}
      style={styles.row}
    >
      <View style={[styles.main, stacked ? styles.mainStacked : null]}>
        <View style={styles.text}>
          <Text numberOfLines={2} style={[type.body, styles.title, { color: palette.label }]}>
            {row.name}
          </Text>
          <Text style={[type.subheadline, { color: palette.secondary }]}>{row.date}</Text>
        </View>
        <View style={stacked ? styles.valueStacked : styles.value}>
          <Text style={[type.headline, styles.number, { color: palette.label }]}>{row.value}</Text>
          <Text style={[type.footnote, styles.number, { color: palette.secondary }]}>
            {row.detail}
          </Text>
        </View>
      </View>
      <Chevron />
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: ROW_INSET,
    paddingVertical: 10,
  },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md },
  mainStacked: { flexDirection: 'column', alignItems: 'stretch', gap: space.xxs },
  text: { flexShrink: 1, minWidth: 0, gap: space.xxs },
  title: { fontWeight: '600' },
  value: { marginLeft: 'auto', alignItems: 'flex-end' },
  valueStacked: { alignItems: 'flex-start' },
  number: { fontVariant: numberVariant },
});
