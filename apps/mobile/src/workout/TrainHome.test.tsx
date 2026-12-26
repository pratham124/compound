import { fireEvent, render, screen } from '@testing-library/react-native';

import { noPersonalRecords } from './personalRecords.ts';
import { TrainHome } from './TrainHome.tsx';

const noop = () => {};

it('shows Start workout on its own straight below the Next day card, then the other sections, and no exercise list', async () => {
  await render(
    <TrainHome
      starting={false}
      disabled={false}
      onStart={noop}
      routines={{ kind: 'ready', routines: [] }}
      onNewRoutine={noop}
      onOpenRoutine={noop}
      onRetryRoutines={noop}
      past={{ kind: 'ready', workouts: [] }}
      onOpenPast={noop}
      onRetryPast={noop}
      records={noPersonalRecords}
      unit="kg"
      onOpenRecord={() => {}}
      onSeeAllRecords={() => {}}
    />,
  );

  const shown = screen.getAllByLabelText(
    /^(Next day|Start workout|Past workouts|Routines|Personal records|Exercise list)$/,
  );

  expect(shown.map((element) => element.props.accessibilityLabel)).toEqual([
    'Next day',
    'Start workout',
    'Past workouts',
    'Routines',
    'Personal records',
  ]);
  expect(screen.queryByRole('button', { name: 'All exercises' })).toBeNull();
});

it('disables Start workout while loading or starting and reports busy while starting', async () => {
  const onStart = jest.fn();

  await render(
    <TrainHome
      starting={false}
      disabled
      onStart={onStart}
      routines={{ kind: 'ready', routines: [] }}
      onNewRoutine={noop}
      onOpenRoutine={noop}
      onRetryRoutines={noop}
      past={{ kind: 'ready', workouts: [] }}
      onOpenPast={noop}
      onRetryPast={noop}
      records={noPersonalRecords}
      unit="kg"
      onOpenRecord={noop}
      onSeeAllRecords={noop}
    />,
  );
  const disabledRow = screen.getByRole('button', { name: 'Start workout' });

  expect(disabledRow).toBeDisabled();
  expect(disabledRow).not.toBeBusy();
  await fireEvent.press(disabledRow);
  expect(onStart).not.toHaveBeenCalled();

  await render(
    <TrainHome
      starting
      disabled={false}
      onStart={onStart}
      routines={{ kind: 'ready', routines: [] }}
      onNewRoutine={noop}
      onOpenRoutine={noop}
      onRetryRoutines={noop}
      past={{ kind: 'ready', workouts: [] }}
      onOpenPast={noop}
      onRetryPast={noop}
      records={noPersonalRecords}
      unit="kg"
      onOpenRecord={noop}
      onSeeAllRecords={noop}
    />,
  );
  const busyRow = screen.getByRole('button', { name: 'Start workout' });

  expect(busyRow).toBeDisabled();
  expect(busyRow).toBeBusy();
  await fireEvent.press(busyRow);
  expect(onStart).not.toHaveBeenCalled();
});
