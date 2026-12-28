import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ComponentProps } from 'react';

import { Routine } from '../routines/routine.ts';
import { PastWorkout } from './pastWorkouts.ts';
import { noPersonalRecords } from './personalRecords.ts';
import { TrainHome } from './TrainHome.tsx';

const noop = () => {};

const id = (n: number) => `01930000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const exercise = (n: number, exerciseId: string) => ({ id: id(n), exerciseId, sets: 3, reps: 8 });

const upperLower = Routine.parse({
  id: id(1),
  name: 'Upper/lower',
  days: [
    { id: id(2), name: 'Upper', exercises: [exercise(3, 'Pullups')] },
    {
      id: id(4),
      name: 'Lower',
      exercises: [
        exercise(5, 'Barbell_Squat'),
        exercise(6, 'Pullups'),
        exercise(7, 'Pushups'),
        exercise(8, 'Barbell_Deadlift'),
        exercise(9, 'Barbell_Bench_Press_-_Medium_Grip'),
      ],
    },
  ],
});

const fullBody = Routine.parse({
  id: id(11),
  name: 'Full body',
  days: [{ id: id(12), name: 'All of it', exercises: [] }],
});

const upperDone = PastWorkout.parse({
  id: id(21),
  startedAt: new Date(2026, 10, 3, 18).getTime(),
  finishedAt: new Date(2026, 10, 3, 19).getTime(),
  exerciseIds: ['Pullups'],
  routineDay: { routineId: id(1), dayId: id(2), routineName: 'Upper/lower', dayName: 'Upper' },
});

async function renderHome(props: Partial<ComponentProps<typeof TrainHome>> = {}) {
  await render(
    <TrainHome
      starting={false}
      startingDay={null}
      disabled={false}
      onStart={noop}
      onStartDay={noop}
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
      {...props}
    />,
  );
}

const withRoutines = {
  routines: { kind: 'ready', routines: [upperLower, fullBody] },
  past: { kind: 'ready', workouts: [upperDone] },
} as const satisfies Partial<ComponentProps<typeof TrainHome>>;

const sections = () =>
  screen
    .getAllByLabelText(/^(Next day|Start workout|Past workouts|Routines|Personal records)$/)
    .map((element) => String(element.props.accessibilityLabel));

beforeEach(() => {
  // Saturday 7 November 2026, as in the mockup.
  jest.useFakeTimers({ now: new Date(2026, 10, 7, 9) });
});

afterEach(() => {
  jest.useRealTimers();
});

it('invites a first routine above Start workout and the other sections when there is none', async () => {
  const onNewRoutine = jest.fn();

  await renderHome({ onNewRoutine });

  expect(sections()).toEqual([
    'Next day',
    'Start workout',
    'Past workouts',
    'Routines',
    'Personal records',
  ]);
  expect(screen.getByRole('header', { name: 'No routines yet' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Make a routine' }));
  expect(onNewRoutine).toHaveBeenCalledTimes(1);
});

it("leads with the current routine's next day, and nothing about it but its place and how much there is to do", async () => {
  const onStartDay = jest.fn();

  await renderHome({ ...withRoutines, onStartDay });

  expect(sections()).toEqual([
    'Next day',
    'Start workout',
    'Past workouts',
    'Routines',
    'Personal records',
  ]);

  const card = within(screen.getByLabelText('Next day'));

  expect(card.getByRole('header', { name: 'Next day, Lower' })).toHaveTextContent('Lower');
  expect(card.getAllByText(/./).map((text) => text.props.children)).toEqual([
    'Lower',
    '5 exercises',
    'Upper/lower, day 2 of 2',
    'Start Lower',
  ]);
  expect(card.queryByTestId('glyph-play')).toBeNull();
  await fireEvent.press(card.getByRole('button', { name: 'Start Lower' }));
  expect(onStartDay).toHaveBeenLastCalledWith({ routine: upperLower, day: upperLower.days[1] });
});

const upperDoneToday = PastWorkout.parse({
  ...upperDone,
  id: id(23),
  startedAt: new Date(2026, 10, 7, 7).getTime(),
  finishedAt: new Date(2026, 10, 7, 8).getTime(),
});

it('is done for today once a day of the active routine is finished, until midnight', async () => {
  jest.setSystemTime(new Date(2026, 10, 7, 23, 59, 30));
  await renderHome({
    ...withRoutines,
    onScreen: false,
    past: { kind: 'ready', workouts: [upperDoneToday] },
  });

  const card = within(screen.getByLabelText('Next day'));

  expect(card.getByRole('header', { name: 'Done for today' })).toBeOnTheScreen();
  expect(card.getByText('Upper finished, Lower is next')).toBeOnTheScreen();
  expect(card.getByTestId('mochi-happy-eyes', { includeHiddenElements: true })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /^Start (Upper|Lower)$/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Start workout' })).toBeEnabled();
  expect(screen.getByText('Lower next, 2 days')).toBeOnTheScreen();

  await act(() => jest.advanceTimersByTime(30_000));
  expect(screen.queryByText('Done for today')).toBeNull();
  expect(screen.getByRole('button', { name: 'Start Lower' })).toBeOnTheScreen();
});

it.each([
  { finished: 'a day of a routine that is no longer active', active: fullBody, next: 'All of it' },
  { finished: 'an empty workout', active: upperLower, next: 'Upper' },
])('still offers the next day after $finished today', async ({ finished, active, next }) => {
  const workout =
    finished === 'an empty workout' ? { ...upperDoneToday, routineDay: null } : upperDoneToday;

  const routines = [upperLower, fullBody].map((routine) => ({
    ...routine,
    currentSince: routine.id === active.id ? 1 : null,
  }));

  await renderHome({
    routines: { kind: 'ready', routines },
    past: { kind: 'ready', workouts: [workout] },
  });

  expect(screen.queryByText('Done for today')).toBeNull();
  expect(screen.getByRole('button', { name: `Start ${next}` })).toBeOnTheScreen();
});

it('says only what was finished when the routine has no days left', async () => {
  await renderHome({
    routines: { kind: 'ready', routines: [{ ...upperLower, days: [] }] },
    past: { kind: 'ready', workouts: [upperDoneToday] },
  });

  expect(screen.getByText('Upper finished')).toBeOnTheScreen();
});

it('lists every routine together, says which is active and what it has next, and opens the one tapped', async () => {
  const onOpenRoutine = jest.fn();

  await renderHome({ ...withRoutines, onOpenRoutine });

  const list = within(screen.getByLabelText('Routines'));

  expect(list.getByText('Lower next, 2 days')).toBeOnTheScreen();
  await fireEvent.press(
    list.getByRole('button', { name: 'Upper/lower, active routine, Lower next, 2 days' }),
  );
  await fireEvent.press(list.getByRole('button', { name: 'Full body, 1 day' }));
  expect(onOpenRoutine.mock.calls).toEqual([[upperLower], [fullBody]]);
});

it('draws no hairline on either side of the active routine', async () => {
  const third = Routine.parse({ ...fullBody, id: id(13), name: 'Third' });
  const fourth = Routine.parse({ ...fullBody, id: id(14), name: 'Fourth' });
  const active = { ...upperLower, currentSince: 1 };

  await renderHome({
    ...withRoutines,
    routines: { kind: 'ready', routines: [fullBody, active, third, fourth] },
  });

  const list = within(screen.getByLabelText('Routines'));

  expect(list.getAllByTestId('row-separator')).toHaveLength(1);
});

it.each([{ kind: 'loading' }, { kind: 'failed' }] as const)(
  "doesn't say which day is next while past workouts are $kind, but still lists the active routine",
  async (past) => {
    await renderHome({ ...withRoutines, past });

    expect(screen.queryByLabelText('Next day')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Upper/lower, active routine, 2 days' }),
    ).toBeOnTheScreen();
  },
);

it('disables every way to start while workouts are opening or one is starting, and shows only what is starting as busy', async () => {
  const onStart = jest.fn();

  await renderHome({ ...withRoutines, disabled: true, onStart });
  const row = screen.getByRole('button', { name: 'Start workout' });

  expect(row).toBeDisabled();
  expect(row).not.toBeBusy();
  await fireEvent.press(row);
  expect(onStart).not.toHaveBeenCalled();

  expect(screen.getByRole('button', { name: 'Start Lower' })).toBeDisabled();

  await renderHome({ ...withRoutines, starting: true, onStart });
  expect(screen.getByRole('button', { name: 'Start workout' })).toBeBusy();
  expect(screen.getByRole('button', { name: 'Start Lower' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Start Lower' })).not.toBeBusy();
  await fireEvent.press(screen.getByRole('button', { name: 'Start workout' }));
  expect(onStart).not.toHaveBeenCalled();

  await renderHome({ ...withRoutines, startingDay: upperLower.days[1]?.id ?? null });
  expect(screen.getByRole('button', { name: 'Start workout' })).not.toBeBusy();
  expect(screen.getByRole('button', { name: 'Start workout' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Start Lower' })).toBeBusy();
});
