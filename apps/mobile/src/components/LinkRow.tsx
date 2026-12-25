import { Children, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { layout, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { PressableScale } from './PressableScale.tsx';

/** The mockup's `chevR`, at the end of a row that opens something. */
export function Chevron() {
  const { palette } = useAppearance();

  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" accessible={false}>
      <Path
        d="M9 5l7 7-7 7"
        fill="none"
        stroke={palette.secondary}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** One card of rows, with a hairline between them that starts at the rows' text. */
export function RowCard({ children }: { children: ReactNode }) {
  const { palette } = useAppearance();

  return (
    <View style={[styles.card, { backgroundColor: palette.card }]}>
      {Children.toArray(children).map((row, index) => (
        <View key={index}>
          {index > 0 ? (
            <View style={[styles.separator, { backgroundColor: palette.separator }]} />
          ) : null}
          {row}
        </View>
      ))}
    </View>
  );
}

type LinkRowProps = {
  leading?: ReactNode;
  title: string;
  summary?: string;
  accessibilityLabel: string;
  tone?: 'default' | 'accent';
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
};

/** A row that opens a page or starts an action: its name, optional grey summary under it, and a chevron (or spinner while busy). */
export function LinkRow({
  leading,
  title,
  summary,
  accessibilityLabel,
  tone = 'default',
  disabled,
  busy,
  onPress,
}: LinkRowProps) {
  const { palette } = useAppearance();
  const inactive = Boolean(disabled) || Boolean(busy);

  const titleColor = inactive
    ? palette.secondary
    : tone === 'accent'
      ? palette.accent
      : palette.label;

  const state =
    disabled !== undefined || busy !== undefined
      ? { busy: Boolean(busy), disabled: inactive }
      : undefined;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={state}
      disabled={inactive}
      onPress={onPress}
      style={summary === undefined ? styles.rowSingle : styles.row}
    >
      {leading}
      <View style={styles.text}>
        <Text numberOfLines={2} style={[type.body, styles.title, { color: titleColor }]}>
          {title}
        </Text>
        {summary === undefined ? null : (
          <Text numberOfLines={1} style={[type.subheadline, { color: palette.secondary }]}>
            {summary}
          </Text>
        )}
      </View>
      {busy ? <ActivityIndicator color={palette.accent} /> : <Chevron />}
    </PressableScale>
  );
}

export const ROW_INSET = layout.cardPadding;

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, paddingVertical: space.xs },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: ROW_INSET },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: ROW_INSET,
    paddingVertical: 10,
  },
  rowSingle: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: ROW_INSET,
    paddingVertical: 10,
  },
  text: { flex: 1, minWidth: 0, gap: space.xxs },
  title: { fontWeight: '600' },
});
