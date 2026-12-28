import type { ComponentProps } from 'react';

import { LinkRow } from '../components/LinkRow.tsx';
import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { plural } from '../text/plural.ts';
import type { RoutineDay } from './routine.ts';
import { NextLabel } from './routineRows.tsx';

type DayRowProps = {
  day: RoutineDay;
  /** Whether it's the day Train shows first. */
  next: boolean;
} & Pick<
  ComponentProps<typeof LinkRow>,
  'afterHandle' | 'accessibilityActions' | 'onAccessibilityAction' | 'onPress'
>;

/** A day on its routine's page, which opens the day's own page: its name, and its exercises on one line. */
export function DayRow({ day, next, ...row }: DayRowProps) {
  const catalogue = useCatalogue();

  const summary =
    day.exercises.length === 0
      ? 'No exercises yet'
      : day.exercises.map(({ exerciseId }) => catalogue.nameOf(exerciseId)).join(', ');

  return (
    <LinkRow
      {...row}
      title={day.name}
      summary={summary}
      badge={<NextLabel shown={next} />}
      accessibilityLabel={[
        day.name,
        ...(next ? ['next'] : []),
        plural(day.exercises.length, 'exercise'),
      ].join(', ')}
    />
  );
}
