import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Keyboard } from 'react-native';

import { bundledCatalogue } from './catalogue.ts';
import { AccountCustomExercises } from './CustomExercisesProvider.tsx';
import { ExerciseList } from './ExerciseList.tsx';

const inclinePress = new Set(
  bundledCatalogue.exercises
    .filter((exercise) => exercise.name === 'Incline Dumbbell Press')
    .map((exercise) => exercise.id),
);

function SignedOut({ children }: { children: ReactNode }) {
  return <AccountCustomExercises userId={null}>{children}</AccountCustomExercises>;
}

it('lets a person search, filter and open an exercise from the bundled list', async () => {
  const select = jest.fn();

  await render(<ExerciseList onSelect={select} onNew={() => {}} />, { wrapper: SignedOut });
  await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'incline dumbbell press');
  await fireEvent.press(screen.getByRole('button', { name: 'Chest' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Incline Dumbbell Press, Dumbbell' }));

  expect(select).toHaveBeenCalledWith('Incline_Dumbbell_Press');
  await fireEvent.press(screen.getByRole('button', { name: 'Legs' }));
  expect(screen.getByText('No matching exercises')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'All' }));
  expect(
    screen.getByRole('button', { name: 'Incline Dumbbell Press, Dumbbell' }),
  ).toBeOnTheScreen();
});

it('puts the keyboard away before opening the form for a new exercise, with what was searched for', async () => {
  const steps: string[] = [];

  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {
    steps.push('keyboard away');
  });

  try {
    await render(
      <ExerciseList onSelect={() => {}} onNew={(name) => steps.push(`form for ${name}`)} />,
      { wrapper: SignedOut },
    );
    await fireEvent.changeText(screen.getByLabelText('Search exercises'), ' Landmine twist ');
    await fireEvent.press(screen.getByRole('button', { name: 'Add your own exercise' }));

    expect(steps).toEqual(['keyboard away', 'form for Landmine twist']);
  } finally {
    dismiss.mockRestore();
  }
});

it('marks only the exercises already in the workout', async () => {
  await render(
    <ExerciseList compact inWorkout={inclinePress} onSelect={() => {}} onNew={() => {}} />,
    { wrapper: SignedOut },
  );
  await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'dumbbell press');

  const marked = screen.getByRole('button', {
    name: 'Incline Dumbbell Press, Dumbbell, in workout',
  });

  expect(marked.props.accessibilityHint).toBe('Goes to it in your workout.');
  expect(screen.getByText('Dumbbell · In workout')).toBeOnTheScreen();
  expect(screen.getAllByText('In workout', { exact: false })).toHaveLength(1);
  expect(screen.queryAllByLabelText(/in workout$/)).toHaveLength(1);
});

it('marks exercises already in the routine day as In day and disables tapping them', async () => {
  const select = jest.fn();

  await render(<ExerciseList compact inDay={inclinePress} onSelect={select} onNew={() => {}} />, {
    wrapper: SignedOut,
  });
  await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'dumbbell press');

  const marked = screen.getByRole('button', { name: 'Incline Dumbbell Press, Dumbbell, in day' });

  expect(marked).toBeDisabled();
  expect(screen.getByText('Dumbbell · In day')).toBeOnTheScreen();
  expect(screen.queryByText('In workout', { exact: false })).toBeNull();

  await fireEvent.press(marked);
  expect(select).not.toHaveBeenCalled();
});
