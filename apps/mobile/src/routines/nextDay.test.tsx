import { fireEvent, screen, waitFor, within } from 'expo-router/testing-library';

import type { Workout } from '../workout/workout.ts';
import { Routine } from './routine.ts';
import { withTrainApp } from './trainTestApp.tsx';

const LONG_FLOW_MS = 30_000;

const upperLower = Routine.parse({
  id: '01930000-0000-7000-8000-000000000001',
  name: 'Upper/lower',
  days: [
    {
      id: '01930000-0000-7000-8000-000000000002',
      name: 'Upper',
      exercises: [
        { id: '01930000-0000-7000-8000-000000000003', exerciseId: 'Pullups', sets: 1, reps: 8 },
      ],
    },
    { id: '01930000-0000-7000-8000-000000000004', name: 'Lower', exercises: [] },
  ],
});

const fullBody = Routine.parse({
  id: '01930000-0000-7000-8000-000000000011',
  name: 'Full body',
  days: [{ id: '01930000-0000-7000-8000-000000000012', name: 'All of it', exercises: [] }],
});

const button = (name: string) => screen.findByRole('button', { name });

async function finishAndReturn() {
  await fireEvent.press(await button('Finish'));
  await fireEvent.press(await button('Done'));
  await waitFor(() => expect(screen).toHavePathname('/train'));
}

it(
  "is done for today and moves on when the next day is finished offline, listing it by name, and not for an empty workout or another routine's day",
  async () => {
    await withTrainApp(async ({ routines, open }) => {
      await routines.save(upperLower);
      await routines.save(fullBody);
      await open('/train');

      await screen.findByRole('header', { name: 'Next day, Upper' });
      const card = within(screen.getByLabelText('Next day'));

      await fireEvent.press(card.getByRole('button', { name: 'Start Upper' }));
      await screen.findByLabelText('Set 1 reps');
      await finishAndReturn();
      await screen.findByRole('header', { name: 'Done for today' });
      expect(screen.getByText('Upper finished, Lower is next')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Start Lower' })).toBeNull();
      await screen.findByRole('button', { name: /^Upper, \w+day, Upper\/lower, Under 1 min$/ });

      await fireEvent.press(await button('Start workout'));
      await finishAndReturn();
      await screen.findByText('2 workouts');
      expect(
        screen.getByRole('button', { name: /^\w+day, 0 exercises, Under 1 min$/ }),
      ).toBeOnTheScreen();
      expect(screen.getByText('Upper finished, Lower is next')).toBeOnTheScreen();

      await fireEvent.press(await button('Full body, 1 day'));
      await fireEvent.press(await button('All of it, 0 exercises'));
      await fireEvent.press(await button('Start All of it'));
      await waitFor(() => expect(screen).toHavePathname('/train'));
      await finishAndReturn();
      await screen.findByText('3 workouts');
      expect(screen.getByText('Upper finished, Lower is next')).toBeOnTheScreen();
    });
  },
  LONG_FLOW_MS,
);

it(
  'retries the day that failed to start from Train, not an empty workout',
  async () => {
    await withTrainApp(async ({ routines, workouts, open }) => {
      await routines.save(upperLower);
      let refuse = true;

      await open('/train', {
        workouts: {
          ...workouts,
          save: async (workout: Workout) => {
            if (refuse) {
              throw new Error('disk full');
            }

            await workouts.save(workout);
          },
        },
      });

      await fireEvent.press(await button('Start Upper'));
      const retry = await button('Could not save the workout. Retry');

      refuse = false;
      await fireEvent.press(retry);

      // Not an async `waitFor`: it can return with the fake clock still running, and the set rows then throw outside any test.
      await screen.findByLabelText('Set 1 reps');
      expect((await workouts.active())?.routineDay?.dayName).toBe('Upper');
    });
  },
  LONG_FLOW_MS,
);
