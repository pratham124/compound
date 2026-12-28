import { StyleSheet, Text, View } from 'react-native';

import { Chevron, ROW_INSET } from '../../components/LinkRow.tsx';
import { PressableScale } from '../../components/PressableScale.tsx';
import type { Routine, RoutineDay } from '../../routines/routine.ts';
import { plural } from '../../text/plural.ts';
import { radius, space, type } from '../../theme/tokens.ts';
import { useAppearance } from '../../theme/useAppearance.ts';
import { CondensationBeads } from './CondensationBeads.tsx';

/** Leaves the tile's corners concentric with the card's. */
const TILE_INSET = radius.card - radius.row;

type ActiveRoutineRowProps = {
  routine: Routine;
  /** Null until past workouts have been read, and for a routine with no days. */
  nextDay: RoutineDay | null;
  /** Whether the screen it's on is showing; its beads stay still while it isn't. */
  onScreen: boolean;
  onPress: () => void;
};

/** The active routine in Train's list: a clay tile with condensation running down it. */
export function ActiveRoutineRow({ routine, nextDay, onScreen, onPress }: ActiveRoutineRowProps) {
  const { palette } = useAppearance();
  const days = plural(routine.days.length, 'day');
  const next = nextDay === null ? null : `${nextDay.name} next`;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={[
        routine.name,
        'active routine',
        ...(next === null ? [] : [next]),
        days,
      ].join(', ')}
      onPress={onPress}
      pressableStyle={styles.inset}
      style={[styles.tile, { backgroundColor: palette.accentSoft }]}
    >
      <CondensationBeads moving={onScreen} />
      <View style={styles.text}>
        <Text numberOfLines={2} style={[type.headline, { color: palette.label }]}>
          {routine.name}
        </Text>
        {/* All in `label`: a long name runs under the beads, where the accent and the grey fall under 4.5:1. */}
        <Text style={[type.subheadline, { color: palette.label }]}>
          {next === null ? null : (
            <>
              <Text style={styles.next}>{next}</Text>
              {', '}
            </>
          )}
          {days}
        </Text>
      </View>
      <Chevron color={palette.label} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  // The card already has `space.xs` above its first row and below its last.
  inset: { marginHorizontal: TILE_INSET, marginVertical: TILE_INSET - space.xs },
  tile: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderRadius: radius.row,
    paddingHorizontal: ROW_INSET - TILE_INSET,
    paddingVertical: 10,
  },
  text: { flex: 1, minWidth: 0, gap: space.xxs },
  next: { fontWeight: '600' },
});
