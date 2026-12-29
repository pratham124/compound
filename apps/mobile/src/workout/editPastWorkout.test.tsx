import { UserId } from '@compound/contracts';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { AccessibilityInfo, ActionSheetIOS, Alert } from 'react-native';

import RootLayout from '../../app/_layout.tsx';
import TabsLayout from '../../app/(tabs)/_layout.tsx';
import Train from '../../app/(tabs)/train.tsx';
import ExerciseInfo from '../../app/exercises/[id].tsx';
import AddExercise from '../../app/train/add-exercise.tsx';
import EditWorkoutScreen from '../../app/train/edit-workout.tsx';
import PastWorkoutsScreen from '../../app/train/workouts.tsx';
import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { createDeletedItems } from '../sync/deletedItems.ts';
import { Workout, WorkoutId } from './workout.ts';
import { WorkoutStoreContext } from './WorkoutStoreContext.ts';
import { createWorkoutStore } from './workoutStore.ts';
import { openTestDatabase } from './workoutTestDatabase.ts';

// Each step waits on the router and the database, and the suite runs beside the server's in CI.
const LONG_FLOW_MS = 30_000;

const person = UserId.parse('00000000-0000-4000-8000-000000000001');
const workoutId = WorkoutId.parse('00000000-0000-4000-8000-000000000003');
const startedAt = new Date(2024, 2, 15, 18).getTime();

const authClient: ShellAuthClient = {
  useSession: () => ({
    data: { user: { id: person, name: 'Test person', email: 'person@example.test' } },
    isPending: false,
  }),
  getCookie: async () => '',
  signOut: async () => {},
};

const routes = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/train': Train,
  'train/workouts': PastWorkoutsScreen,
  'train/edit-workout': EditWorkoutScreen,
  'train/add-exercise': AddExercise,
  'exercises/[id]': ExerciseInfo,
};

const squats = Workout.parse({
  id: workoutId,
  startedAt,
  finishedAt: startedAt + 45 * 60_000,
  exercises: [
    {
      id: '00000000-0000-4000-8000-000000000004',
      exerciseId: 'Barbell_Squat',
      sets: ['5', '4'].map((reps, index) => ({
        id: `00000000-0000-4000-8000-00000000001${index}`,
        reps,
        weight: '100',
        unit: 'kg',
        done: true,
      })),
    },
    {
      id: '00000000-0000-4000-8000-000000000006',
      exerciseId: 'Pullups',
      sets: [
        {
          id: '00000000-0000-4000-8000-000000000007',
          reps: '8',
          weight: '',
          unit: 'kg',
          done: true,
        },
      ],
    },
  ],
});

let network: jest.SpiedFunction<typeof globalThis.fetch>;
let database: ReturnType<typeof openTestDatabase>;
let app: Awaited<ReturnType<typeof renderRouter>>;

const store = () => createWorkoutStore(database.db, person);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

const queued = () =>
  database.native.prepare('SELECT kind, item_id FROM sync_outbox ORDER BY rowid').all();

async function openEditor() {
  await fireEvent.press(await screen.findByRole('button', { name: /^6:00 PM, 45 mins/ }));
  await fireEvent.press(button('Edit workout, 6:00 PM'));
  await screen.findByRole('header', { name: 'Edit workout' });
}

/**
 * Router tests get Reanimated's mock, which ends every animation at once, so a finger landing is a whole hold;
 * `EditWorkout.test.tsx` covers the timing. Its result comes back in a microtask, which the router's fake timers hold.
 */
async function holdDelete() {
  await fireEvent(button('Delete workout'), 'pressIn');
  await act(() => jest.runAllTicks());
}

beforeEach(async () => {
  network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));
  database = openTestDatabase();
  await migrateLocalDatabase(database.db);
  await store().save(squats);
  database.native.exec('DELETE FROM sync_outbox');

  const opened = store();
  const open = async () => opened;

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <AuthClientContext value={authClient}>
        <WorkoutStoreContext value={open}>{children}</WorkoutStoreContext>
      </AuthClientContext>
    );
  }

  app = await renderRouter(routes, {
    initialUrl: '/train/workouts?day=2024-03-15',
    wrapper: Wrapper,
  });
});

afterEach(async () => {
  await app.unmount();
  database.native.close();
  network.mockRestore();
  jest.restoreAllMocks();
});

it(
  "changes a finished workout's sets from the calendar offline, typing straight into ticked ones, and saves once",
  async () => {
    await openEditor();
    expect(screen.queryByRole('button', { name: 'Ask Compound' })).toBeNull();

    await fireEvent.changeText(screen.getAllByLabelText('Set 1 reps')[0]!, '6');
    await fireEvent.changeText(screen.getByLabelText('Set 1 weight in kg'), '102.5');
    await fireEvent(screen.getByLabelText('Set 2'), 'accessibilityAction', {
      nativeEvent: { actionName: 'delete' },
    });
    await fireEvent.press(button('Add set to Pullups'));
    await fireEvent.changeText(screen.getByLabelText('Set 2 reps'), '7');
    expect((await store().byId(workoutId))?.exercises).toEqual(squats.exercises);
    expect(queued()).toEqual([]);

    await fireEvent.press(button('Save'));
    await waitFor(() => expect(screen).toHavePathname('/train/workouts'));

    expect(await screen.findByLabelText('Barbell Squat, set 1, 102.5 kg for 6 reps')).toBeVisible();
    expect(
      screen.getByLabelText('Pullups, set 1, bodyweight for 8 reps, set 2, bodyweight for 7 reps'),
    ).toBeVisible();
    expect(queued()).toEqual([{ kind: 'workout', item_id: workoutId }]);
    expect(await store().byId(workoutId)).toMatchObject({
      startedAt: squats.startedAt,
      finishedAt: squats.finishedAt,
    });
  },
  LONG_FLOW_MS,
);

it(
  'removes an exercise and adds another one, asking for its reps before it can be saved',
  async () => {
    await openEditor();
    jest
      .spyOn(ActionSheetIOS, 'showActionSheetWithOptions')
      .mockImplementation((_options, pick) => pick(0));
    await fireEvent.press(button('More for Pullups'));
    await fireEvent.press(button('Add exercise'));
    await waitFor(() => expect(screen).toHavePathname('/train/add-exercise'));
    await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'incline dumbbell press');
    await fireEvent.press(button('Incline Dumbbell Press, Dumbbell'));
    await waitFor(() => expect(screen).toHavePathname('/train/edit-workout'));

    await fireEvent.press(button('Save'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Incline Dumbbell Press, set 1 needs its reps. Fill them in, or untick the set.',
    );
    expect(await store().byId(workoutId)).toEqual(squats);

    await fireEvent.changeText(screen.getAllByLabelText('Set 1 reps')[1]!, '10');
    expect(screen.queryByRole('alert')).toBeNull();

    // Clearing a field to type a new number isn't another refusal, so nothing moves under the finger.
    await fireEvent.changeText(screen.getAllByLabelText('Set 1 reps')[0]!, '');
    expect(screen.queryByRole('alert')).toBeNull();
    await fireEvent.changeText(screen.getAllByLabelText('Set 1 reps')[0]!, '6');
    await fireEvent.press(button('Save'));
    await waitFor(() => expect(screen).toHavePathname('/train/workouts'));

    expect((await store().byId(workoutId))?.exercises.map((entry) => entry.exerciseId)).toEqual([
      'Barbell_Squat',
      'Incline_Dumbbell_Press',
    ]);
  },
  LONG_FLOW_MS,
);

it(
  "keeps the chat button away while an exercise's page is open over the editor, and brings it back on the calendar",
  async () => {
    expect(await screen.findByRole('button', { name: 'Ask Compound' })).toBeVisible();
    await openEditor();
    await fireEvent.press(button('Barbell Squat'));
    await waitFor(() => expect(screen).toHavePathname('/exercises/Barbell_Squat'));
    expect(screen.queryByRole('button', { name: 'Ask Compound' })).toBeNull();

    await act(() => router.back());
    await fireEvent.press(button('Close'));
    await waitFor(() => expect(screen).toHavePathname('/train/workouts'));
    expect(await screen.findByRole('button', { name: 'Ask Compound' })).toBeVisible();
  },
  LONG_FLOW_MS,
);

it(
  'saves once a ticked set with no reps is unticked, as the message offers',
  async () => {
    await openEditor();
    await fireEvent.press(button('Add set to Barbell Squat'));
    await fireEvent.press(button('Save'));
    expect(screen.getByRole('alert')).toHaveTextContent(/^Barbell Squat, set 3 needs its reps/);

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Set 3 done' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await fireEvent.press(button('Save'));
    await waitFor(() => expect(screen).toHavePathname('/train/workouts'));

    expect((await store().byId(workoutId))?.exercises[0]?.sets.map((set) => set.done)).toEqual([
      true,
      true,
      false,
    ]);
  },
  LONG_FLOW_MS,
);

it(
  'closes the card of a workout whose last exercise was removed, leaving one way back into the editor',
  async () => {
    await openEditor();
    jest
      .spyOn(ActionSheetIOS, 'showActionSheetWithOptions')
      .mockImplementation((_options, pick) => pick(0));
    await fireEvent.press(button('More for Barbell Squat'));
    await fireEvent.press(button('More for Pullups'));
    await fireEvent.press(button('Save'));
    await waitFor(() => expect(screen).toHavePathname('/train/workouts'));

    expect(await screen.findByLabelText('6:00 PM, 45 mins, No exercises logged.')).toBeVisible();
    expect(screen.getByText('No exercises logged.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^6:00 PM/ })).toBeNull();
    await fireEvent.press(button('Edit workout, 6:00 PM'));
    expect(await screen.findByRole('header', { name: 'Edit workout' })).toBeVisible();
  },
  LONG_FLOW_MS,
);

it(
  'asks before edits are thrown away, and leaves the workout as it was when they are',
  async () => {
    const ask = jest.spyOn(Alert, 'alert');

    await openEditor();
    await fireEvent.changeText(screen.getByLabelText('Set 1 weight in kg'), '1');
    await act(() => router.back());
    expect(ask).toHaveBeenCalledWith('Discard changes?', undefined, expect.any(Array));
    expect(screen).toHavePathname('/train/edit-workout');

    await act(() => {
      ask.mock.calls[0]?.[2]?.find((option) => option.text === 'Discard')?.onPress?.();
    });
    await waitFor(() => expect(screen).toHavePathname('/train/workouts'));
    expect(await store().byId(workoutId)).toEqual(squats);
    expect(queued()).toEqual([]);

    ask.mockClear();
    await fireEvent.press(button('Edit workout, 6:00 PM'));
    await screen.findByRole('header', { name: 'Edit workout' });
    expect(screen.getByLabelText('Set 1 weight in kg').props.value).toBe('100');
    await fireEvent.press(button('Close'));
    await waitFor(() => expect(screen).toHavePathname('/train/workouts'));
    expect(ask).not.toHaveBeenCalled();
  },
  LONG_FLOW_MS,
);

it(
  'keeps the edits on screen and says so when the phone database refuses them',
  async () => {
    await openEditor();
    await fireEvent.changeText(screen.getByLabelText('Set 1 weight in kg'), '105');
    database.native.exec('ALTER TABLE workouts RENAME TO workouts_away');
    await fireEvent.press(button('Save'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save the workout. Try again.',
    );
    database.native.exec('ALTER TABLE workouts_away RENAME TO workouts');
    expect(screen.getByLabelText('Set 1 weight in kg').props.value).toBe('105');
    await fireEvent.press(button('Save'));
    await waitFor(() => expect(screen).toHavePathname('/train/workouts'));
    expect((await store().byId(workoutId))?.exercises[0]?.sets[0]?.weight).toBe('105');
  },
  LONG_FLOW_MS,
);

it(
  'deletes a finished workout offline once it is held, not tapped, and takes it off the calendar',
  async () => {
    await openEditor();
    await fireEvent.changeText(screen.getByLabelText('Set 1 weight in kg'), '105');
    await fireEvent.press(button('Delete workout'));
    expect(screen.getByRole('alert')).toHaveTextContent('Hold to delete this workout.');
    expect(await store().byId(workoutId)).toEqual(squats);

    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions');
    const ask = jest.spyOn(Alert, 'alert');
    const tap = jest.spyOn(Haptics, 'impactAsync');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await holdDelete();
    await waitFor(() => expect(screen).toHavePathname('/train/workouts'));
    expect(sheet).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    // The row's own warning haptic is the only one.
    expect(tap).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith('Workout deleted');

    expect(await screen.findByText('0 workouts')).toBeVisible();
    expect(await screen.findByText('No workout on Friday, 15 March 2024.')).toBeVisible();
    expect(await store().byId(workoutId)).toBeNull();
    expect(queued()).toEqual([{ kind: 'workout', item_id: workoutId }]);
  },
  LONG_FLOW_MS,
);

it(
  "says the workout was deleted, and doesn't bring it back, when another device deleted it while it was open here",
  async () => {
    await openEditor();
    await fireEvent.changeText(screen.getByLabelText('Set 1 weight in kg'), '105');
    await createDeletedItems(database.db, person).receive({ kind: 'workout', itemId: workoutId });
    await fireEvent.press(button('Save'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This workout was deleted, so it can't be saved.",
    );
    expect(await store().byId(workoutId)).toBeNull();
    expect(queued()).toEqual([]);

    // Nothing is left to save or to lose, whatever is typed next.
    const ask = jest.spyOn(Alert, 'alert');

    await fireEvent.changeText(screen.getByLabelText('Set 1 weight in kg'), '110');
    expect(button('Save')).toBeDisabled();
    await fireEvent.press(button('Close'));
    await waitFor(() => expect(screen).toHavePathname('/train/workouts'));
    expect(ask).not.toHaveBeenCalled();
  },
  LONG_FLOW_MS,
);

it(
  'says so, and keeps the workout, when the phone database refuses the delete',
  async () => {
    await openEditor();
    database.native.exec('ALTER TABLE sync_deleted RENAME TO sync_deleted_away');
    await holdDelete();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not delete the workout. Try again.',
    );
    expect(await store().byId(workoutId)).toEqual(squats);
  },
  LONG_FLOW_MS,
);
