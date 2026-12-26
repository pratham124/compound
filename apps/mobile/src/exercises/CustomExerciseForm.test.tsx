import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { CustomExerciseForm } from './CustomExerciseForm.tsx';
import type { CustomExercise } from './customExercise.ts';
import { AccountCustomExercises } from './CustomExercisesProvider.tsx';
import type { CustomExerciseStore } from './customExerciseStore.ts';
import { CustomExerciseStoreContext } from './CustomExerciseStoreContext.ts';

/** The form filled in and ready to save, on a phone whose saves finish, or fail, only when `finishSaving` is called. */
async function filledInForm({ diskFull = false } = {}) {
  const saves: CustomExercise[] = [];
  const haptic = jest.spyOn(Haptics, 'notificationAsync').mockResolvedValue();
  const onSaved = jest.fn();
  let finishSaving = () => {};

  const slowDisk = new Promise<void>((resolve) => {
    finishSaving = resolve;
  });

  const store: CustomExerciseStore = {
    list: async () => [],
    save: async (exercise) => {
      saves.push(exercise);
      await slowDisk;

      if (diskFull) {
        throw new Error('disk full');
      }
    },
  };

  const openStore = async () => store;

  const ui = (open: boolean) => (
    <CustomExerciseStoreContext value={openStore}>
      <AccountCustomExercises userId="person">
        {open ? <CustomExerciseForm initialName="Landmine twist" onSaved={onSaved} /> : null}
      </AccountCustomExercises>
    </CustomExerciseStoreContext>
  );

  const rendered = await render(ui(true));

  await fireEvent.press(screen.getByRole('button', { name: 'Abdominals' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Barbell' }));

  return {
    saves,
    onSaved,
    haptic,
    finishSaving: () => act(async () => finishSaving()),
    goBack: () => rendered.rerender(ui(false)),
  };
}

afterEach(() => {
  jest.restoreAllMocks();
});

it('saves, buzzes and moves on once when Save is tapped twice before the screen can react', async () => {
  const form = await filledInForm();
  const save = screen.getByRole('button', { name: 'Save exercise' });

  await act(async () => {
    void fireEvent.press(save);
    void fireEvent.press(save);
  });
  await form.finishSaving();

  expect(form.saves).toHaveLength(1);
  expect(form.onSaved.mock.calls).toEqual([[form.saves[0]?.id]]);
  expect(form.haptic.mock.calls).toEqual([[Haptics.NotificationFeedbackType.Success]]);
});

it.each([
  [
    'the name',
    () => fireEvent.changeText(screen.getByLabelText('Exercise name'), 'Landmine press'),
  ],
  ['the muscle', () => fireEvent.press(screen.getByRole('button', { name: 'Shoulders' }))],
  ['the equipment', () => fireEvent.press(screen.getByRole('button', { name: 'Dumbbell' }))],
])('drops the save-failed message once %s changes', async (_, change) => {
  const form = await filledInForm({ diskFull: true });

  await fireEvent.press(screen.getByRole('button', { name: 'Save exercise' }));
  await form.finishSaving();
  expect(screen.getByRole('alert')).toHaveTextContent('Could not save the exercise. Try again.');
  expect(form.haptic).not.toHaveBeenCalled();

  await change();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('does not move on when the person has gone back before the save finishes', async () => {
  const form = await filledInForm();

  await fireEvent.press(screen.getByRole('button', { name: 'Save exercise' }));
  await form.goBack();
  await form.finishSaving();

  expect(form.saves).toHaveLength(1);
  expect(form.onSaved).not.toHaveBeenCalled();
});
