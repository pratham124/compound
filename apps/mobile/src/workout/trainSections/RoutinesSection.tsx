import { Text, View } from 'react-native';

import type { Routine } from '../../routines/routine.ts';
import { Button } from '../../components/Button.tsx';
import { DashedAddTile } from '../../components/DashedAddTile.tsx';
import { LinkRow, RowCard } from '../../components/LinkRow.tsx';
import { plural } from '../../routines/routineRows.tsx';
import type { RoutinesState } from '../../routines/RoutinesProvider.tsx';
import { type } from '../../theme/tokens.ts';
import { useAppearance } from '../../theme/useAppearance.ts';
import { sectionStyles } from './sectionStyles.ts';

type RoutinesSectionProps = {
  routines: RoutinesState;
  onNewRoutine: () => void;
  onOpenRoutine: (routine: Routine) => void;
  onRetry: () => void;
};

/** Every saved routine, then New routine (the mockup's "Other routines" group, before a routine can be current). */
export function RoutinesSection({
  routines,
  onNewRoutine,
  onOpenRoutine,
  onRetry,
}: RoutinesSectionProps) {
  const { palette } = useAppearance();

  return (
    <View accessibilityLabel="Routines" style={sectionStyles.section}>
      <Text
        accessibilityRole="header"
        style={[type.subheadline, sectionStyles.groupHeading, { color: palette.secondary }]}
      >
        Routines
      </Text>
      {routines.kind === 'failed' ? (
        <Button
          palette={palette}
          label="Could not open routines. Retry"
          variant="quiet"
          onPress={onRetry}
        />
      ) : null}
      {routines.kind === 'ready' && routines.routines.length > 0 ? (
        <RowCard>
          {routines.routines.map((routine) => {
            const days = plural(routine.days.length, 'day');

            return (
              <LinkRow
                key={routine.id}
                title={routine.name}
                summary={days}
                accessibilityLabel={`${routine.name}, ${days}`}
                onPress={() => onOpenRoutine(routine)}
              />
            );
          })}
        </RowCard>
      ) : null}
      <DashedAddTile
        label="New routine"
        disabled={routines.kind !== 'ready'}
        onPress={onNewRoutine}
      />
    </View>
  );
}
