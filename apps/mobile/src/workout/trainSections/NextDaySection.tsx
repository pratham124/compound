import { StyleSheet, Text, View } from 'react-native';

import { ClayButton } from '../../components/ClayButton.tsx';
import { Mochi } from '../../components/Mochi.tsx';
import type { Routine, RoutineDay } from '../../routines/routine.ts';
import { plural } from '../../text/plural.ts';
import { space, type } from '../../theme/tokens.ts';
import { useAppearance } from '../../theme/useAppearance.ts';
import { sectionStyles } from './sectionStyles.ts';

type NextDaySectionProps = {
  routine: Routine;
  day: RoutineDay;
  /** The day's place in the routine, from 1. */
  number: number;
  starting: boolean;
  disabled: boolean;
  onStart: () => void;
};

/** The current routine's next day, the first thing on Train. */
export function NextDaySection({
  routine,
  day,
  number,
  starting,
  disabled,
  onStart,
}: NextDaySectionProps) {
  const { palette } = useAppearance();
  const grey = { color: palette.secondary };

  return (
    <View
      accessibilityLabel="Next day"
      style={[sectionStyles.card, { backgroundColor: palette.card }]}
    >
      <View style={styles.top}>
        <Text
          accessibilityRole="header"
          accessibilityLabel={`Next day, ${day.name}`}
          style={[type.title2, styles.name, { color: palette.label }]}
        >
          {day.name}
        </Text>
        <Text style={[type.subheadline, grey]}>{plural(day.exercises.length, 'exercise')}</Text>
      </View>
      <Text style={[type.subheadline, grey]}>
        {`${routine.name}, day ${number} of ${routine.days.length}`}
      </Text>
      <View style={styles.start}>
        <ClayButton
          fit="block"
          label={`Start ${day.name}`}
          busy={starting}
          disabled={disabled}
          onPress={onStart}
        />
      </View>
    </View>
  );
}

type DoneTodaySectionProps = {
  /** The day of the current routine finished today. */
  finished: string;
  /** Null for a routine with no days. */
  next: RoutineDay | null;
};

/** What stands in for the next day once one has been finished today: nothing to start, and what comes next time. */
export function DoneTodaySection({ finished, next }: DoneTodaySectionProps) {
  const { palette } = useAppearance();

  return (
    <View
      accessibilityLabel="Next day"
      style={[sectionStyles.card, styles.done, { backgroundColor: palette.card }]}
    >
      <View style={styles.doneText}>
        <Text accessibilityRole="header" style={[type.title2, { color: palette.label }]}>
          Done for today
        </Text>
        <Text style={[type.subheadline, { color: palette.secondary }]}>
          {next === null ? `${finished} finished` : `${finished} finished, ${next.name} is next`}
        </Text>
      </View>
      <Mochi variant="calm" palette={palette} width={48} height={38} />
    </View>
  );
}

const styles = StyleSheet.create({
  done: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  doneText: { flex: 1, minWidth: 0, gap: space.xs },
  // A name too long to share the line takes it all, and the count goes under it.
  top: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: space.md,
  },
  name: { flexShrink: 1 },
  start: { marginTop: space.md },
});
