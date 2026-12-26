import { render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ownExercise, WithOwnExercise } from '../exercises/OwnExerciseTestProvider.tsx';
import { Routine } from './routine.ts';
import { DayPage, RoutinePage } from './RoutinePages.tsx';

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const routine = Routine.parse({
  id: '01930000-0000-7000-8000-000000000001',
  name: 'Push pull',
  days: [
    {
      id: '01930000-0000-7000-8000-000000000002',
      name: 'Push',
      exercises: [
        {
          id: '01930000-0000-7000-8000-000000000003',
          exerciseId: 'Barbell_Squat',
          sets: 3,
          reps: 8,
        },
        {
          id: '01930000-0000-7000-8000-000000000004',
          exerciseId: ownExercise.id,
          sets: 3,
          reps: 8,
        },
      ],
    },
  ],
});

it("sums up a day whose custom exercise hasn't downloaded yet without showing its id", async () => {
  await render(
    <RoutinePage
      routine={routine}
      onOpenDay={() => {}}
      onAddDay={() => {}}
      addDayDisabled={false}
    />,
  );

  expect(screen.getByText('Barbell Squat, Exercise unavailable')).toBeOnTheScreen();
});

it("says a bundled exercise opens instructions and pictures, and a person's own opens its details", async () => {
  const [day] = routine.days;

  if (day === undefined) throw new Error('expected fixture day');

  await render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <WithOwnExercise>
        <DayPage
          routine={routine}
          day={day}
          starting={false}
          blocked={null}
          onOpenExercise={() => {}}
          onStart={() => {}}
        />
      </WithOwnExercise>
    </SafeAreaProvider>,
  );

  const own = await screen.findByRole('button', { name: 'Landmine twist, 3 sets of 8 reps' });

  expect(own.props.accessibilityHint).toBe('Opens exercise details.');
  expect(
    screen.getByRole('button', { name: 'Barbell Squat, 3 sets of 8 reps' }).props.accessibilityHint,
  ).toBe('Opens exercise instructions and pictures.');
});
