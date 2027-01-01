import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { blob, layout, radius, space, type, type Palette } from '../theme/tokens.ts';

export type SettingsRowProps = {
  lead?: ReactNode;
  label: string;
  /** A grey line under the label, saying more about it. */
  detail?: string;
  palette: Palette;
  /** At larger text sizes the trailing part drops under the label instead of squeezing beside it. */
  stacked: boolean;
  /** True for a text value that should take what room is left and be cut off; false for a fixed-size control. */
  trailFills: boolean;
  children?: ReactNode;
};

/** One row of a list group (`.lrow` in the mockup): label on the left, a value or control on the right. */
export function SettingsRow({
  lead,
  label,
  detail,
  palette,
  stacked,
  trailFills,
  children,
}: SettingsRowProps) {
  return (
    <View testID={`row-${label}`} style={[styles.row, stacked ? styles.rowStacked : null]}>
      <View style={[styles.labelGroup, trailFills ? styles.labelFixed : null]}>
        {lead}
        {detail === undefined ? (
          <Text style={[type.body, styles.labelText, { color: palette.label }]}>{label}</Text>
        ) : (
          <View accessible style={styles.labelText}>
            <Text style={[type.body, styles.labelStrong, { color: palette.label }]}>{label}</Text>
            <Text style={[type.footnote, { color: palette.secondary }]}>{detail}</Text>
          </View>
        )}
      </View>
      {children === undefined ? null : (
        <View
          testID={`trail-${label}`}
          style={[
            trailFills ? styles.trailFills : styles.trailFixed,
            stacked
              ? [
                  styles.trailStacked,
                  lead === undefined ? null : { paddingLeft: blob.width + space.md },
                ]
              : null,
          ]}
        >
          {children}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: layout.minTouch,
    paddingVertical: space.sm,
    paddingHorizontal: 10,
    borderRadius: radius.row,
  },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch' },
  labelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    flexShrink: 1,
    flexGrow: 1,
    paddingVertical: space.xxs,
  },
  labelFixed: { flexShrink: 0, flexGrow: 0 },
  labelText: { flexShrink: 1 },
  labelStrong: { fontWeight: '600' },
  trailFixed: { flexShrink: 0, marginLeft: space.md },
  trailFills: { flexShrink: 1, flexGrow: 1, marginLeft: space.md },
  trailStacked: { marginLeft: 0 },
});
