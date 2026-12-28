import { Children, type ReactNode } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { layout, numberVariant, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { PressableScale } from './PressableScale.tsx';

/** The mockup's `chevR`, at the end of a row that opens something. */
export function Chevron({ color }: { color?: string }) {
  const { palette } = useAppearance();

  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" accessible={false}>
      <Path
        d="M9 5l7 7-7 7"
        fill="none"
        stroke={color ?? palette.secondary}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

type RowCardProps = {
  /** The place of a row drawn as its own tile, from 0. It has no hairline above or below. */
  tile?: number;
  children: ReactNode;
};

/** One card of rows, with a hairline between them that starts at the rows' text. */
export function RowCard({ tile, children }: RowCardProps) {
  const { palette } = useAppearance();

  return (
    <View style={[styles.card, { backgroundColor: palette.card }]}>
      {Children.toArray(children).map((row, index) => (
        <View key={index}>
          {index > 0 && index !== tile && index - 1 !== tile ? (
            <View
              testID="row-separator"
              style={[styles.separator, { backgroundColor: palette.separator }]}
            />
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
  /** A number at the end of the row, such as a workout's length. At larger text sizes it drops under the title. */
  value?: string;
  /** A small label in the same place as `value`, such as Next on a routine's next day. */
  badge?: ReactNode;
  accessibilityLabel: string;
  tone?: 'default' | 'accent';
  disabled?: boolean;
  busy?: boolean;
  /** Starts at its own left edge, because a drag handle beside it has already made the space. */
  afterHandle?: boolean;
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  onPress: () => void;
};

/** A row that opens a page or starts an action: its name, optional grey summary under it, and a chevron (or spinner while busy). */
export function LinkRow({
  leading,
  title,
  summary,
  value,
  badge,
  accessibilityLabel,
  tone = 'default',
  disabled,
  busy,
  afterHandle = false,
  accessibilityActions,
  onAccessibilityAction,
  onPress,
}: LinkRowProps) {
  const { palette } = useAppearance();
  const stacked = useWindowDimensions().fontScale >= layout.largerTextFrom;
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

  const valueText =
    value === undefined ? null : (
      <Text
        style={[
          type.headline,
          styles.value,
          { color: inactive ? palette.secondary : palette.label },
        ]}
      >
        {value}
      </Text>
    );

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={state}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      disabled={inactive}
      onPress={onPress}
      style={[
        summary === undefined ? styles.rowSingle : styles.row,
        afterHandle ? styles.afterHandle : null,
      ]}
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
        {stacked ? valueText : null}
        {stacked && badge !== undefined ? <View style={styles.badge}>{badge}</View> : null}
      </View>
      {stacked ? null : valueText}
      {stacked ? null : badge}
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
  // The right side matches a plain row's, inside a card that is `space.xs` narrower.
  afterHandle: { paddingLeft: space.xs, paddingRight: ROW_INSET - space.xs },
  text: { flex: 1, minWidth: 0, gap: space.xxs },
  title: { fontWeight: '600' },
  value: { fontVariant: numberVariant },
  badge: { alignItems: 'flex-start' },
});
