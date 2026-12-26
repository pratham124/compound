import { render, screen } from '@testing-library/react-native';

import { ExerciseDetail } from './ExerciseDetail.tsx';
import { bundledCatalogue } from './catalogue.ts';
import { asExercise, CustomExercise } from './customExercise.ts';

it('shows the selected exercise instructions, equipment and each image', async () => {
  const exercise = bundledCatalogue.find('Incline_Dumbbell_Press');

  if (exercise === undefined) throw new Error('Known catalogue exercise is missing');

  await render(<ExerciseDetail exercise={exercise} />);

  expect(screen.getByRole('header', { name: 'Incline Dumbbell Press' })).toBeOnTheScreen();
  expect(screen.getByText('Dumbbell')).toBeOnTheScreen();
  expect(screen.getByText('Chest')).toBeOnTheScreen();
  expect(
    screen.getByText(/Lie back on an incline bench with a dumbbell in each hand atop your thighs/),
  ).toBeOnTheScreen();
  expect(screen.getByLabelText('Incline Dumbbell Press, picture 1 of 2')).toBeOnTheScreen();
  expect(screen.getByLabelText('Incline Dumbbell Press, picture 2 of 2')).toBeOnTheScreen();
});

it("leaves the instructions out for a person's own exercise, which never has any", async () => {
  const own = asExercise(
    CustomExercise.parse({
      id: '01930000-0000-7000-8000-000000000011',
      name: 'Landmine twist',
      primaryMuscle: 'abdominals',
      equipment: 'barbell',
    }),
  );

  await render(<ExerciseDetail exercise={own} />);

  expect(screen.getByRole('header', { name: 'Landmine twist' })).toBeOnTheScreen();
  expect(screen.getByText('Abdominals')).toBeOnTheScreen();
  expect(screen.getByText('Barbell')).toBeOnTheScreen();
  expect(screen.queryByRole('header', { name: 'How to do it' })).toBeNull();
  expect(screen.queryByText('No instructions listed.')).toBeNull();
});

it('says so when a bundled exercise has no instructions', async () => {
  const exercise = bundledCatalogue.find('Iron_Cross');

  if (exercise === undefined) throw new Error('Known catalogue exercise is missing');

  await render(<ExerciseDetail exercise={exercise} />);

  expect(screen.getByRole('header', { name: 'How to do it' })).toBeOnTheScreen();
  expect(screen.getByText('No instructions listed.')).toBeOnTheScreen();
});
