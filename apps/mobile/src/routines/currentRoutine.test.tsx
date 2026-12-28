import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';
import { AccessibilityInfo } from 'react-native';

import { currentRoutine, Routine } from './routine.ts';
import { chooseOption, openOptions, withTrainApp } from './trainTestApp.tsx';

const LONG_FLOW_MS = 30_000;

const upperLower = Routine.parse({
  id: '01930000-0000-7000-8000-000000000001',
  name: 'Upper/lower',
  days: [{ id: '01930000-0000-7000-8000-000000000002', name: 'Upper', exercises: [] }],
});

const pushPull = Routine.parse({
  id: '01930000-0000-7000-8000-000000000011',
  name: 'Push pull',
  days: [
    { id: '01930000-0000-7000-8000-000000000012', name: 'Push', exercises: [] },
    { id: '01930000-0000-7000-8000-000000000013', name: 'Pull', exercises: [] },
  ],
});

const setActive = 'Set as active routine';

const menuTitles = () =>
  screen.getAllByRole('menuitem').map((item) => String(item.props.accessibilityLabel));

afterEach(() => {
  jest.restoreAllMocks();
});

it(
  'makes a saved routine current from its menu with no connection, and leaves the other routines alone',
  async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const selection = jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue();

    await withTrainApp(async ({ routines, open }) => {
      await routines.save(upperLower);
      await routines.save(pushPull);
      await open(`/train/routine?id=${pushPull.id}`);

      await openOptions();
      expect(menuTitles()).toEqual([setActive, 'Edit routine']);
      expect(screen.queryByText('Next')).toBeNull();
      await fireEvent.press(screen.getByRole('menuitem', { name: setActive }));

      expect(screen.queryAllByRole('menuitem')).toEqual([]);
      expect(selection).toHaveBeenCalledTimes(1);
      await screen.findByRole('button', { name: 'Push, next, 0 exercises' });
      await waitFor(() =>
        expect(announce).toHaveBeenCalledWith('Push pull is now the active routine'),
      );
      await waitFor(async () =>
        expect(currentRoutine(await routines.list())?.name).toBe('Push pull'),
      );
      expect((await routines.list())[0]).toEqual(upperLower);

      await openOptions();
      await screen.findAllByRole('menuitem');
      expect(menuTitles()).toEqual(['Active routine', 'Edit routine']);
      expect(screen.getByRole('menuitem', { name: 'Active routine' })).toBeDisabled();
    });
  },
  LONG_FLOW_MS,
);

it(
  "reorders the days of a routine that isn't the active one, which has no next day",
  async () => {
    await withTrainApp(async ({ routines, open }) => {
      await routines.save(upperLower);
      await routines.save(pushPull);
      await open('/train');

      await fireEvent.press(await screen.findByRole('button', { name: 'Push pull, 2 days' }));
      await fireEvent(
        await screen.findByRole('button', { name: 'Pull, 0 exercises' }),
        'accessibilityAction',
        { nativeEvent: { actionName: 'move-up' } },
      );
      await waitFor(async () =>
        expect((await routines.list())[1]?.days.map((day) => day.name)).toEqual(['Pull', 'Push']),
      );
      expect(currentRoutine(await routines.list())?.name).toBe('Upper/lower');
      expect(screen.queryByText('Next')).toBeNull();
    });
  },
  LONG_FLOW_MS,
);

it.each([
  { outcome: 'saved', save: async () => {} },
  {
    outcome: 'refused',
    save: async () => {
      throw new Error('disk full');
    },
  },
])(
  'neither speaks nor buzzes on the next screen when the change is $outcome after the person has gone back',
  async ({ save }) => {
    // Cleared because React Native's Jest setup already mocks it, so earlier tests' calls are still on it.
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
    const buzz = jest.spyOn(Haptics, 'notificationAsync').mockResolvedValue();
    const held = Promise.withResolvers<void>();
    const finished = jest.fn();

    await withTrainApp(async ({ routines, open }) => {
      await routines.save(upperLower);
      await routines.save(pushPull);
      await open('/train', {
        routines: {
          ...routines,
          save: async () => {
            await held.promise;
            finished();
            await save();
          },
        },
      });
      await fireEvent.press(await screen.findByRole('button', { name: 'Push pull, 2 days' }));
      await chooseOption(setActive);

      await act(() => router.back());
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Routine options' })).toBeNull(),
      );
      await act(async () => held.resolve());
      await waitFor(() => expect(finished).toHaveBeenCalled());
      await act(async () => undefined);

      expect(announce).not.toHaveBeenCalled();
      expect(buzz).not.toHaveBeenCalled();
    });
  },
  LONG_FLOW_MS,
);

it(
  'says so with an error haptic, and keeps the old current routine, when the database refuses the change',
  async () => {
    const buzz = jest.spyOn(Haptics, 'notificationAsync').mockResolvedValue();

    await withTrainApp(async ({ routines, open }) => {
      await routines.save(upperLower);
      await routines.save(pushPull);
      await open(`/train/routine?id=${pushPull.id}`, {
        routines: {
          ...routines,
          save: async () => {
            throw new Error('disk full');
          },
        },
      });

      await chooseOption(setActive);

      await screen.findByText('Could not make this the active routine. Try again.');
      expect(buzz.mock.calls).toEqual([[Haptics.NotificationFeedbackType.Error]]);
      await waitFor(() => expect(screen.queryByText('Next')).toBeNull());
      await openOptions();
      expect(screen.getByRole('menuitem', { name: setActive })).toBeEnabled();
    });
  },
  LONG_FLOW_MS,
);
