import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';
import { AccessibilityInfo } from 'react-native';

import { sortableCallbacks } from '../components/sortablesMock.tsx';
import { Routine } from './routine.ts';
import type { RoutineStore } from './routineStore.ts';
import { withTrainApp } from './trainTestApp.tsx';

const LONG_FLOW_MS = 30_000;

const threeDays = Routine.parse({
  id: '01930000-0000-7000-8000-000000000001',
  name: 'Push pull legs',
  days: [
    { id: '01930000-0000-7000-8000-000000000002', name: 'Push', exercises: [] },
    { id: '01930000-0000-7000-8000-000000000003', name: 'Pull', exercises: [] },
    { id: '01930000-0000-7000-8000-000000000004', name: 'Legs', exercises: [] },
  ],
});

const url = `/train/routine?id=${threeDays.id}`;
const dayRow = (name: string) => screen.findByRole('button', { name });

const shownOrder = () =>
  screen
    .getAllByRole('button', { name: /^(Push|Pull|Legs), / })
    .map((row) => String(row.props.accessibilityLabel).split(',')[0]);

const savedOrder = async (routines: RoutineStore) =>
  (await routines.list())[0]?.days.map((day) => day.name);

const keyOf = (name: string) => threeDays.days.find((day) => day.name === name)?.id ?? '';

async function drag(name: string, fromIndex: number, toIndex: number) {
  const key = keyOf(name);

  await act(async () => {
    sortableCallbacks('grid').onDragStart({ key, fromIndex });
    sortableCallbacks('grid').onDragEnd({ key, fromIndex, toIndex });
  });
}

it(
  "saves each drop of a day dragged on its routine's page, and shows two quick ones at once while the first is still saving",
  async () => {
    await withTrainApp(async ({ routines, open }) => {
      await routines.save(threeDays);
      let release: () => void = () => {};

      const slowDisk = new Promise<void>((resolve) => {
        release = resolve;
      });

      await open(url, {
        routines: {
          ...routines,
          save: async (routine) => {
            await slowDisk;
            await routines.save(routine);
          },
        },
      });

      await dayRow('Push, next, 0 exercises');
      await drag('Push', 0, 2);
      expect(shownOrder()).toEqual(['Pull', 'Legs', 'Push']);
      expect(screen.getByRole('button', { name: 'Pull, next, 0 exercises' })).toBeOnTheScreen();
      await drag('Legs', 1, 0);
      expect(shownOrder()).toEqual(['Legs', 'Pull', 'Push']);

      await act(async () => release());
      await waitFor(async () =>
        expect(await savedOrder(routines)).toEqual(['Legs', 'Pull', 'Push']),
      );
      expect(shownOrder()).toEqual(['Legs', 'Pull', 'Push']);
    });
  },
  LONG_FLOW_MS,
);

it(
  'puts the day back and says so when the database refuses the new order, until an order is saved',
  async () => {
    await withTrainApp(async ({ routines, open }) => {
      await routines.save(threeDays);
      let refuse = true;

      await open(url, {
        routines: {
          ...routines,
          save: async (routine) => {
            if (refuse) {
              throw new Error('disk full');
            }

            await routines.save(routine);
          },
        },
      });

      await dayRow('Push, next, 0 exercises');
      await drag('Push', 0, 2);

      await screen.findByText('Could not save the new order. Try again.');
      await waitFor(() => expect(shownOrder()).toEqual(['Push', 'Pull', 'Legs']));

      refuse = false;
      await drag('Push', 0, 2);
      await waitFor(() =>
        expect(screen.queryByText('Could not save the new order. Try again.')).toBeNull(),
      );
      expect(shownOrder()).toEqual(['Pull', 'Legs', 'Push']);
    });
  },
  LONG_FLOW_MS,
);

it(
  'opens the day that is tapped, but not while another is being dragged',
  async () => {
    await withTrainApp(async ({ routines, open }) => {
      await routines.save(threeDays);
      await open(url);
      const legs = await dayRow('Legs, 0 exercises');
      const lift = { key: keyOf('Push'), fromIndex: 0 };

      expect(screen.getAllByTestId('day-handle')).toHaveLength(3);
      await act(async () => sortableCallbacks('grid').onDragStart(lift));
      await fireEvent.press(legs);
      expect(screen).toHavePathname('/train/routine');

      await act(async () => sortableCallbacks('grid').onDragEnd({ ...lift, toIndex: 0 }));
      await fireEvent.press(await dayRow('Legs, 0 exercises'));
      await waitFor(() =>
        expect(screen).toHavePathnameWithParams(
          `/train/routine-day?routine=${threeDays.id}&day=${keyOf('Legs')}`,
        ),
      );
    });
  },
  LONG_FLOW_MS,
);

it(
  'lets a screen reader move a day one place at a time, only where there is a place to go',
  async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    try {
      await withTrainApp(async ({ routines, open }) => {
        await routines.save(threeDays);
        await open(url);

        const actionsOf = (name: string) =>
          screen
            .getByRole('button', { name })
            .props.accessibilityActions.map((action: { label: string }) => action.label);

        await dayRow('Push, next, 0 exercises');
        expect(actionsOf('Push, next, 0 exercises')).toEqual(['Move down']);
        expect(actionsOf('Pull, 0 exercises')).toEqual(['Move up', 'Move down']);
        expect(actionsOf('Legs, 0 exercises')).toEqual(['Move up']);

        await fireEvent(
          screen.getByRole('button', { name: 'Legs, 0 exercises' }),
          'accessibilityAction',
          { nativeEvent: { actionName: 'move-up' } },
        );

        await waitFor(async () =>
          expect(await savedOrder(routines)).toEqual(['Push', 'Legs', 'Pull']),
        );
        expect(announce).toHaveBeenLastCalledWith('Legs, day 2 of 3');
      });
    } finally {
      announce.mockRestore();
    }
  },
  LONG_FLOW_MS,
);
