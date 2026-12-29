import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { motion } from '../theme/tokens.ts';
import { EditWorkout } from './EditWorkout.tsx';
import { Workout } from './workout.ts';

const ONE_FRAME_MS = 16;

const empty = Workout.parse({
  id: '00000000-0000-4000-8000-000000000001',
  startedAt: 1000,
  finishedAt: 2000,
  exercises: [],
});

const onDelete = jest.fn();
const deleteRow = () => screen.getByRole('button', { name: 'Delete workout' });
const passing = (ms: number) => act(() => jest.advanceTimersByTime(ms));

async function renderEditor({ busy = false } = {}) {
  await render(
    <EditWorkout
      workout={empty}
      unit="kg"
      dirty={false}
      busy={busy}
      refusal={null}
      onEdit={() => {}}
      onRemove={() => {}}
      onAddExercise={() => {}}
      focus={null}
      onFocusHandled={() => {}}
      onSave={() => {}}
      onDelete={onDelete}
      onClose={() => {}}
    />,
  );
}

let buzz: jest.SpiedFunction<typeof Haptics.notificationAsync>;

beforeEach(() => {
  jest.useFakeTimers();
  onDelete.mockClear();
  buzz = jest.spyOn(Haptics, 'notificationAsync').mockResolvedValue();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('deletes once the row has been held to the end, with one warning haptic', async () => {
  await renderEditor();
  expect(deleteRow().props['accessibilityHint']).toBe('Double-tap and hold to delete this workout');
  await fireEvent(deleteRow(), 'pressIn');
  await passing(motion.holdToDeleteMs - 100);
  expect(onDelete).not.toHaveBeenCalled();

  await passing(100 + ONE_FRAME_MS);
  expect(onDelete).toHaveBeenCalledTimes(1);
  expect(buzz.mock.calls).toEqual([[Haptics.NotificationFeedbackType.Warning]]);
});

it('says to hold when let go early, keeping what a delete does in sight, until the next touch', async () => {
  await renderEditor();
  await fireEvent(deleteRow(), 'pressIn');
  await passing(motion.holdToDeleteMs - 100);
  await fireEvent(deleteRow(), 'pressOut');
  await fireEvent(deleteRow(), 'press');
  await passing(motion.holdToDeleteMs);

  expect(onDelete).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Hold to delete this workout.');
  expect(
    screen.getByText("Its sets also leave your records. This can't be undone."),
  ).toBeOnTheScreen();

  await fireEvent(screen.getByRole('button', { name: 'Add exercise' }), 'touchStart');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('deletes nothing and says nothing when a scroll takes the touch away', async () => {
  await renderEditor();
  const row = deleteRow();

  // The responder events React Native itself sends, so this runs Pressable's own handling of a touch lost to a scroll.
  const touch = {
    persist: () => {},
    currentTarget: { measure: () => {} },
    nativeEvent: { touches: [], changedTouches: [], pageX: 0, pageY: 0, timestamp: 0 },
  };

  await fireEvent(row, 'responderGrant', touch);
  await passing(motion.holdToDeleteMs / 2);
  await fireEvent(row, 'responderTerminate', touch);
  await passing(motion.holdToDeleteMs * 2);

  expect(onDelete).not.toHaveBeenCalled();
  expect(buzz).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('cannot be held while a save or delete is under way', async () => {
  await renderEditor({ busy: true });
  await fireEvent(deleteRow(), 'pressIn');
  await passing(motion.holdToDeleteMs + ONE_FRAME_MS);

  expect(onDelete).not.toHaveBeenCalled();
});
