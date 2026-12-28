import { Text, View } from 'react-native';

import type { Routine, RoutineDay } from '../../routines/routine.ts';
import { Button } from '../../components/Button.tsx';
import { DashedAddTile } from '../../components/DashedAddTile.tsx';
import { LinkRow, RowCard } from '../../components/LinkRow.tsx';
import { plural } from '../../text/plural.ts';
import type { RoutinesState } from '../../routines/RoutinesProvider.tsx';
import { type } from '../../theme/tokens.ts';
import { useAppearance } from '../../theme/useAppearance.ts';
import { ActiveRoutineRow } from './ActiveRoutineRow.tsx';
import { sectionStyles } from './sectionStyles.ts';

type RoutinesSectionProps = {
  routines: RoutinesState;
  /** The routine Train follows, drawn as a tile in its place in the list. */
  current: Routine | null;
  /** The current routine's next day, when it's known. */
  nextDay: RoutineDay | null;
  onScreen: boolean;
  onNewRoutine: () => void;
  onOpenRoutine: (routine: Routine) => void;
  onRetry: () => void;
};

/** Every saved routine, each opening its page, then New routine. */
export function RoutinesSection({
  routines,
  current,
  nextDay,
  onScreen,
  onNewRoutine,
  onOpenRoutine,
  onRetry,
}: RoutinesSectionProps) {
  const { palette } = useAppearance();
  const saved = routines.kind === 'ready' ? routines.routines : [];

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
      {saved.length > 0 ? (
        <RowCard tile={saved.findIndex((routine) => routine.id === current?.id)}>
          {saved.map((routine) => {
            if (routine.id === current?.id) {
              return (
                <ActiveRoutineRow
                  key={routine.id}
                  routine={routine}
                  nextDay={nextDay}
                  onScreen={onScreen}
                  onPress={() => onOpenRoutine(routine)}
                />
              );
            }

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
