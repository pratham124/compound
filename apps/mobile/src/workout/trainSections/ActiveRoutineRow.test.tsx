import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Routine } from '../../routines/routine.ts';
import { colors } from '../../theme/tokens.ts';
import { ActiveRoutineRow } from './ActiveRoutineRow.tsx';

const id = (n: number) => `01930000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const upperLower = Routine.parse({
  id: id(1),
  name: 'Upper/lower',
  days: [{ id: id(2), name: 'Upper', exercises: [] }],
});

it('keeps all of its text in the title colour, because a long name runs under the beads', async () => {
  await render(
    <ActiveRoutineRow
      routine={upperLower}
      nextDay={upperLower.days[0] ?? null}
      onScreen={false}
      onPress={() => {}}
    />,
  );

  const colourOf = (text: string) =>
    StyleSheet.flatten(screen.getByText(text).props['style']).color;

  expect(colourOf('Upper/lower')).toBe(colors.light.label);
  expect(colourOf('Upper next, 1 day')).toBe(colors.light.label);
  // Takes the colour of the line it's in.
  expect(colourOf('Upper next')).toBeUndefined();
});
