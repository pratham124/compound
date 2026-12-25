import * as Haptics from 'expo-haptics';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AccessibilityInfo, Dimensions, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { createGestureController } from 'react-native-gesture-handler/jest-utils';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Exercise } from '@compound/contracts';

import { ownExercise, WithOwnExercise } from '../exercises/OwnExerciseTestProvider.tsx';
import { STAR_SIZE } from './BestYetStar.tsx';
import { noLastTimes, type LastTime } from './lastTime.ts';
import { noPersonalRecords, personalRecords } from './personalRecords.ts';
import { setColumn } from './SetRow.tsx';
import { WorkoutLogger } from './WorkoutLogger.tsx';
import { Workout, WorkoutSet } from './workout.ts';

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function Root({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <GestureHandlerRootView>{children}</GestureHandlerRootView>
    </SafeAreaProvider>
  );
}

const workout = Workout.parse({
  id: '00000000-0000-4000-8000-000000000003',
  startedAt: 1000,
  finishedAt: null,
  exercises: [
    {
      id: '00000000-0000-4000-8000-000000000004',
      exerciseId: 'Pushups',
      sets: [
        {
          id: '00000000-0000-4000-8000-000000000005',
          reps: '8',
          weight: '',
          unit: 'kg',
          done: false,
        },
      ],
    },
  ],
});

it('ticks the visible clock once a second', async () => {
  jest.useFakeTimers({ now: 1_000_000 });

  try {
    await render(
      <WorkoutLogger
        workout={{ ...workout, startedAt: 999_000 }}
        unit="kg"
        error={false}
        finishing={false}
        onEdit={() => {}}
        onRemove={() => {}}
        onRetry={() => {}}
        onFinish={() => {}}
        onAddExercise={() => {}}
        focus={null}
        onFocusHandled={() => {}}
        lastTimes={noLastTimes}
        records={noPersonalRecords}
      />,
      { wrapper: Root },
    );
    expect(screen.getByTestId('workout-clock')).toHaveTextContent('0:01');
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId('workout-clock')).toHaveTextContent('0:02');
  } finally {
    jest.useRealTimers();
  }
});

it('logs a weightless set and exposes editable numeric fields and finish', async () => {
  const edit = jest.fn();
  const finish = jest.fn();
  const target = { exerciseId: workout.exercises[0]?.id, setId: workout.exercises[0]?.sets[0]?.id };

  await render(
    <WorkoutLogger
      workout={workout}
      unit="lb"
      error={false}
      finishing={false}
      onEdit={edit}
      onRemove={() => {}}
      onRetry={() => {}}
      onFinish={finish}
      onAddExercise={() => {}}
      focus={null}
      onFocusHandled={() => {}}
      lastTimes={noLastTimes}
      records={noPersonalRecords}
    />,
    { wrapper: Root },
  );
  await fireEvent.changeText(screen.getByLabelText('Set 1 added weight in lb'), '22.5');
  expect(edit).toHaveBeenNthCalledWith(1, { kind: 'weight', target, weight: '22.5', unit: 'lb' });
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Set 1 done' }));
  expect(edit).toHaveBeenNthCalledWith(2, { kind: 'done', target, done: true });
  await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
  expect(finish).toHaveBeenCalledTimes(1);
});

it("says a bundled exercise opens instructions and pictures, and a person's own opens its details", async () => {
  const [pushups] = workout.exercises;

  await render(
    <WithOwnExercise>
      <WorkoutLogger
        workout={Workout.parse({
          ...workout,
          exercises: [
            pushups,
            {
              id: '00000000-0000-4000-8000-000000000014',
              exerciseId: ownExercise.id,
              sets: [],
            },
          ],
        })}
        unit="kg"
        error={false}
        finishing={false}
        onEdit={() => {}}
        onRemove={() => {}}
        onRetry={() => {}}
        onFinish={() => {}}
        onAddExercise={() => {}}
        focus={null}
        onFocusHandled={() => {}}
        lastTimes={noLastTimes}
        records={noPersonalRecords}
      />
    </WithOwnExercise>,
    { wrapper: Root },
  );

  const own = await screen.findByRole('button', { name: 'Landmine twist' });

  expect(own.props.accessibilityHint).toBe('Opens exercise details.');
  expect(screen.getByRole('button', { name: 'Pushups' }).props.accessibilityHint).toBe(
    'Opens exercise instructions and pictures.',
  );
});

it("shows a custom exercise that hasn't downloaded yet as unavailable, without its id, and its sets still work", async () => {
  const notDownloaded = '01930000-0000-7000-8000-000000000011';

  await render(
    <WorkoutLogger
      workout={Workout.parse({
        ...workout,
        exercises: workout.exercises.map((exercise) => ({
          ...exercise,
          exerciseId: notDownloaded,
        })),
      })}
      unit="kg"
      error={false}
      finishing={false}
      onEdit={() => {}}
      onRemove={() => {}}
      onRetry={() => {}}
      onFinish={() => {}}
      onAddExercise={() => {}}
      focus={null}
      onFocusHandled={() => {}}
      lastTimes={noLastTimes}
      records={noPersonalRecords}
    />,
    { wrapper: Root },
  );

  expect(screen.getByRole('header', { name: 'Exercise unavailable' })).toBeOnTheScreen();
  expect(screen.queryByText(notDownloaded, { exact: false })).toBeNull();
  expect(screen.getByRole('checkbox', { name: 'Set 1 done' })).toBeEnabled();
});

it('removes a set through its delete accessibility action, and not while finishing', async () => {
  const remove = jest.fn();

  const logger = (finishing: boolean) => (
    <WorkoutLogger
      workout={workout}
      unit="kg"
      error={false}
      finishing={finishing}
      onEdit={() => {}}
      onRemove={remove}
      onRetry={() => {}}
      onFinish={() => {}}
      onAddExercise={() => {}}
      focus={null}
      onFocusHandled={() => {}}
      lastTimes={noLastTimes}
      records={noPersonalRecords}
    />
  );

  const view = await render(logger(false), { wrapper: Root });
  const setNumber = screen.getByLabelText('Set 1, Up next');

  expect(setNumber.props.accessibilityActions).toEqual([{ name: 'delete', label: 'Delete set' }]);
  await fireEvent(setNumber, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
  expect(remove).toHaveBeenCalledWith({
    kind: 'set',
    exerciseId: workout.exercises[0]?.id,
    setId: workout.exercises[0]?.sets[0]?.id,
  });

  remove.mockClear();
  await view.rerender(logger(true));
  await fireEvent(screen.getByLabelText('Set 1, Up next'), 'accessibilityAction', {
    nativeEvent: { actionName: 'delete' },
  });
  expect(remove).not.toHaveBeenCalled();
});

function measuredRow(element: ReturnType<typeof screen.getByLabelText>) {
  let node = element.parent;

  while (node !== null && node.props.onLayout === undefined) {
    node = node.parent;
  }

  if (node === null) {
    throw new Error('The set row does not measure its width');
  }

  return node;
}

describe('swiping a set left', () => {
  const removal = {
    kind: 'set',
    exerciseId: workout.exercises[0]?.id,
    setId: workout.exercises[0]?.sets[0]?.id,
  };

  async function swipeRow() {
    const remove = jest.fn();

    await render(
      <WorkoutLogger
        workout={workout}
        unit="kg"
        error={false}
        finishing={false}
        onEdit={() => {}}
        onRemove={remove}
        onRetry={() => {}}
        onFinish={() => {}}
        onAddExercise={() => {}}
        focus={null}
        onFocusHandled={() => {}}
        lastTimes={noLastTimes}
        records={noPersonalRecords}
      />,
      { wrapper: Root },
    );
    await fireEvent(measuredRow(screen.getByLabelText('Set 1, Up next')), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 52 } },
    });
    const pan = createGestureController(`swipe-${workout.exercises[0]?.sets[0]?.id}`);

    pan.begin();
    pan.activate({ translationX: -30 });

    return { remove, pan };
  }

  it('deletes the set when let go past half the row width', async () => {
    const { remove, pan } = await swipeRow();

    pan.update({ translationX: -160 });
    pan.end({ translationX: -160 });
    await waitFor(() => expect(remove).toHaveBeenCalledWith(removal));
  });

  it.each([
    ['let go before half the row width', [-140]],
    ['dragged past half and back before letting go', [-200, -140]],
  ])('keeps the set when %s', async (_case, path) => {
    const { remove, pan } = await swipeRow();

    for (const translationX of path) {
      pan.update({ translationX });
    }

    pan.end({ translationX: path.at(-1) });
    await act(async () => {
      await new Promise(setImmediate);
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it('keeps the set when the swipe is cancelled past half the row width', async () => {
    const { remove, pan } = await swipeRow();

    pan.update({ translationX: -200 });
    pan.cancel({ translationX: -200 });
    await act(async () => {
      await new Promise(setImmediate);
    });
    expect(remove).not.toHaveBeenCalled();
  });
});

it('keeps a half-typed weight in the unit it was typed in after the display unit changes', async () => {
  const edit = jest.fn();

  const halfTyped = Workout.parse({
    ...workout,
    exercises: [
      {
        ...workout.exercises[0],
        sets: [{ ...workout.exercises[0]?.sets[0], weight: '22.', unit: 'lb' }],
      },
    ],
  });

  await render(
    <WorkoutLogger
      workout={halfTyped}
      unit="kg"
      error={false}
      finishing={false}
      onEdit={edit}
      onRemove={() => {}}
      onRetry={() => {}}
      onFinish={() => {}}
      onAddExercise={() => {}}
      focus={null}
      onFocusHandled={() => {}}
      lastTimes={noLastTimes}
      records={noPersonalRecords}
    />,
    { wrapper: Root },
  );
  const weight = screen.getByLabelText('Set 1 added weight in lb');

  expect(weight.props.value).toBe('22.');
  expect(screen.getByRole('checkbox', { name: 'Set 1 done' })).toBeDisabled();
  await fireEvent.changeText(weight, '22.5');
  expect(edit).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'weight', weight: '22.5', unit: 'lb' }),
  );
});

it('marks the first unticked set in the workout as up next, across exercises, and no set once all are done', async () => {
  const sets = (done: [boolean, boolean, boolean]) =>
    Workout.parse({
      ...workout,
      exercises: [
        {
          id: '00000000-0000-4000-8000-000000000004',
          exerciseId: 'Pushups',
          sets: [
            {
              id: '00000000-0000-4000-8000-000000000005',
              reps: '8',
              weight: '',
              unit: 'kg',
              done: done[0],
            },
            {
              id: '00000000-0000-4000-8000-000000000006',
              reps: '8',
              weight: '',
              unit: 'kg',
              done: done[1],
            },
          ],
        },
        {
          id: '00000000-0000-4000-8000-000000000007',
          exerciseId: 'Pushups',
          sets: [
            {
              id: '00000000-0000-4000-8000-000000000008',
              reps: '8',
              weight: '',
              unit: 'kg',
              done: done[2],
            },
          ],
        },
      ],
    });

  const logger = (current: Workout) => (
    <WorkoutLogger
      workout={current}
      unit="kg"
      error={false}
      finishing={false}
      onEdit={() => {}}
      onRemove={() => {}}
      onRetry={() => {}}
      onFinish={() => {}}
      onAddExercise={() => {}}
      focus={null}
      onFocusHandled={() => {}}
      lastTimes={noLastTimes}
      records={noPersonalRecords}
    />
  );

  const setLabels = () =>
    screen.getAllByLabelText(/^Set \d(, .*)?$/).map((cell) => cell.props.accessibilityLabel);

  const view = await render(logger(sets([false, false, false])), { wrapper: Root });

  expect(setLabels()).toEqual(['Set 1, Up next', 'Set 2', 'Set 1']);
  await view.rerender(logger(sets([true, false, false])));
  expect(setLabels()).toEqual(['Set 1', 'Set 2, Up next', 'Set 1']);
  await view.rerender(logger(sets([true, true, false])));
  expect(setLabels()).toEqual(['Set 1', 'Set 2', 'Set 1, Up next']);
  await view.rerender(logger(sets([true, true, true])));
  expect(setLabels()).toEqual(['Set 1', 'Set 2', 'Set 1']);
});

it('shows one Add exercise button inside the empty-state card, and the dashed tile once an exercise exists', async () => {
  const add = jest.fn();

  const logger = (current: Workout, finishing = false) => (
    <WorkoutLogger
      workout={current}
      unit="kg"
      error={false}
      finishing={finishing}
      onEdit={() => {}}
      onRemove={() => {}}
      onRetry={() => {}}
      onFinish={() => {}}
      onAddExercise={add}
      focus={null}
      onFocusHandled={() => {}}
      lastTimes={noLastTimes}
      records={noPersonalRecords}
    />
  );

  const view = await render(logger({ ...workout, exercises: [] }), { wrapper: Root });

  expect(screen.getByRole('header', { name: 'No exercises yet' })).toBeTruthy();
  expect(screen.getByText('Add one to start logging sets.')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Add exercise' })).toHaveLength(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  expect(add).toHaveBeenCalledTimes(1);

  await view.rerender(logger({ ...workout, exercises: [] }, true));
  add.mockClear();
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  expect(add).not.toHaveBeenCalled();

  await view.rerender(logger(workout));
  expect(screen.queryByText('No exercises yet')).toBeNull();
  expect(screen.getAllByRole('button', { name: 'Add exercise' })).toHaveLength(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  expect(add).toHaveBeenCalledTimes(1);

  await view.rerender(logger(workout, true));
  add.mockClear();
  expect(screen.getByRole('button', { name: 'Add exercise' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  expect(add).not.toHaveBeenCalled();
});

describe('last time', () => {
  const lastSet = (weight: string, reps: string) =>
    WorkoutSet.parse({
      id: '00000000-0000-4000-8000-000000000020',
      reps,
      weight,
      unit: 'kg',
      done: true,
    });

  const twoSets = Workout.parse({
    ...workout,
    exercises: [
      {
        ...workout.exercises[0],
        sets: [
          {
            id: '00000000-0000-4000-8000-000000000005',
            reps: '',
            weight: '',
            unit: 'kg',
            done: false,
          },
          {
            id: '00000000-0000-4000-8000-000000000006',
            reps: '',
            weight: '',
            unit: 'kg',
            done: false,
          },
        ],
      },
    ],
  });

  const pushupsLastTime: LastTime = {
    finishedAt: new Date(new Date().getFullYear(), 0, 6, 10).getTime(),
    sets: [lastSet('70', '8'), lastSet('72.5', '6')],
  };

  const lastTimes = new Map([[Exercise.shape.id.parse('Pushups'), pushupsLastTime]]);

  const window = Dimensions.get('window');

  afterEach(async () => {
    await act(async () => {
      Dimensions.set({ window });
    });
  });

  it.each([1, 2])(
    'shows the Last time button under the name, and no last-time numbers in the set rows (text size %d)',
    async (fontScale) => {
      Dimensions.set({ window: { ...window, fontScale } });
      await render(
        <WorkoutLogger
          workout={twoSets}
          unit="lb"
          error={false}
          finishing={false}
          onEdit={() => {}}
          onRemove={() => {}}
          onRetry={() => {}}
          onFinish={() => {}}
          onAddExercise={() => {}}
          focus={null}
          onFocusHandled={() => {}}
          lastTimes={lastTimes}
          records={noPersonalRecords}
        />,
        { wrapper: Root },
      );

      expect(
        screen.getByRole('button', { name: /^Last time, \w+ 6 January, 2 sets$/ }),
      ).toHaveTextContent(/^Last time · \w{3} 6 Jan$/);
      expect(screen.queryByText(/154\.5|160/)).toBeNull();
      expect(screen.queryByLabelText(/^Last time \d/)).toBeNull();
    },
  );

  it.each([1, 2])(
    'shows no button, and no zeros or dashes, for an exercise done for the first time (text size %d)',
    async (fontScale) => {
      Dimensions.set({ window: { ...window, fontScale } });

      const newSet = (id: string) => ({ id, reps: '', weight: '', unit: 'kg', done: false });

      const mixed = Workout.parse({
        ...workout,
        exercises: [
          {
            id: '00000000-0000-4000-8000-000000000004',
            exerciseId: 'Pushups',
            sets: [
              newSet('00000000-0000-4000-8000-000000000005'),
              newSet('00000000-0000-4000-8000-000000000006'),
              newSet('00000000-0000-4000-8000-000000000007'),
            ],
          },
          {
            id: '00000000-0000-4000-8000-000000000008',
            exerciseId: 'Dips_-_Triceps_Version',
            sets: [newSet('00000000-0000-4000-8000-000000000009')],
          },
        ],
      });

      await render(
        <WorkoutLogger
          workout={mixed}
          unit="kg"
          error={false}
          finishing={false}
          onEdit={() => {}}
          onRemove={() => {}}
          onRetry={() => {}}
          onFinish={() => {}}
          onAddExercise={() => {}}
          focus={null}
          onFocusHandled={() => {}}
          lastTimes={lastTimes}
          records={noPersonalRecords}
        />,
        { wrapper: Root },
      );

      expect(screen.getAllByRole('button', { name: /^Last time, / })).toHaveLength(1);
      expect(screen.queryAllByText(/^(—|0|Last time —)$/)).toEqual([]);
    },
  );
});

describe('the tick haptic', () => {
  const sets = (done: boolean) =>
    Workout.parse({
      ...workout,
      exercises: [
        {
          ...workout.exercises[0],
          sets: [
            {
              id: '00000000-0000-4000-8000-000000000005',
              reps: '8',
              weight: '',
              unit: 'kg',
              done: false,
            },
            { id: '00000000-0000-4000-8000-000000000006', reps: '8', weight: '', unit: 'kg', done },
          ],
        },
      ],
    });

  async function tickFirstSet(current: Workout) {
    const impact = jest.spyOn(Haptics, 'impactAsync').mockResolvedValue();

    await render(
      <WorkoutLogger
        workout={current}
        unit="kg"
        error={false}
        finishing={false}
        onEdit={() => {}}
        onRemove={() => {}}
        onRetry={() => {}}
        onFinish={() => {}}
        onAddExercise={() => {}}
        focus={null}
        onFocusHandled={() => {}}
        lastTimes={noLastTimes}
        records={noPersonalRecords}
      />,
      { wrapper: Root },
    );
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Set 1 done' }));

    return impact;
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('taps lightly when a tick leaves sets to do', async () => {
    const impact = await tickFirstSet(sets(false));

    expect(impact).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
  });

  it('stays silent on the tick that completes the workout, because the protein bar notifies instead', async () => {
    const impact = await tickFirstSet(sets(true));

    expect(impact).not.toHaveBeenCalled();
  });

  it('notifies success instead of the light tap on a tick that earns Best yet', async () => {
    const impact = jest.spyOn(Haptics, 'impactAsync').mockResolvedValue();
    const notify = jest.spyOn(Haptics, 'notificationAsync').mockResolvedValue();

    const records = personalRecords([
      {
        exerciseId: Exercise.shape.id.parse('Pushups'),
        weight: '70',
        reps: '8',
        unit: 'kg',
        finishedAt: 500,
      },
    ]);

    const heavier = Workout.parse({
      ...workout,
      exercises: [
        {
          ...workout.exercises[0],
          sets: [
            {
              id: '00000000-0000-4000-8000-000000000005',
              reps: '8',
              weight: '72.5',
              unit: 'kg',
              done: false,
            },
            {
              id: '00000000-0000-4000-8000-000000000006',
              reps: '8',
              weight: '',
              unit: 'kg',
              done: false,
            },
          ],
        },
      ],
    });

    await render(
      <WorkoutLogger
        workout={heavier}
        unit="kg"
        error={false}
        finishing={false}
        onEdit={() => {}}
        onRemove={() => {}}
        onRetry={() => {}}
        onFinish={() => {}}
        onAddExercise={() => {}}
        focus={null}
        onFocusHandled={() => {}}
        lastTimes={noLastTimes}
        records={records}
      />,
      { wrapper: Root },
    );
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Set 1 done' }));

    expect(notify).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Success);
    expect(impact).not.toHaveBeenCalled();
  });

  it('tells a screen reader "Set N, best yet" on the tick that earns it, and says nothing on a tick that earns none', async () => {
    jest.spyOn(Haptics, 'impactAsync').mockResolvedValue();
    jest.spyOn(Haptics, 'notificationAsync').mockResolvedValue();

    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});

    // React Native's Jest setup already makes this a mock, so spyOn returns it with earlier tests' calls.
    announce.mockClear();

    const records = personalRecords([
      {
        exerciseId: Exercise.shape.id.parse('Pushups'),
        weight: '70',
        reps: '8',
        unit: 'kg',
        finishedAt: 500,
      },
    ]);

    const twoSets = Workout.parse({
      ...workout,
      exercises: [
        {
          ...workout.exercises[0],
          sets: [
            {
              id: '00000000-0000-4000-8000-000000000005',
              reps: '8',
              weight: '60',
              unit: 'kg',
              done: false,
            },
            {
              id: '00000000-0000-4000-8000-000000000006',
              reps: '8',
              weight: '72.5',
              unit: 'kg',
              done: false,
            },
          ],
        },
      ],
    });

    await render(
      <WorkoutLogger
        workout={twoSets}
        unit="kg"
        error={false}
        finishing={false}
        onEdit={() => {}}
        onRemove={() => {}}
        onRetry={() => {}}
        onFinish={() => {}}
        onAddExercise={() => {}}
        focus={null}
        onFocusHandled={() => {}}
        lastTimes={noLastTimes}
        records={records}
      />,
      { wrapper: Root },
    );
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Set 1 done' }));
    expect(announce).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Set 2 done' }));
    expect(announce).toHaveBeenCalledWith('Set 2, best yet');
  });
});

describe('the Best yet star', () => {
  const benchRecords = personalRecords([
    {
      exerciseId: Exercise.shape.id.parse('Pushups'),
      weight: '70',
      reps: '8',
      unit: 'kg',
      finishedAt: 500,
    },
  ]);

  const logged = (done: boolean) =>
    Workout.parse({
      ...workout,
      exercises: [
        {
          ...workout.exercises[0],
          sets: [
            {
              id: '00000000-0000-4000-8000-000000000005',
              reps: '8',
              weight: '72.5',
              unit: 'kg',
              done,
            },
            {
              id: '00000000-0000-4000-8000-000000000006',
              reps: '8',
              weight: '60',
              unit: 'kg',
              done: true,
            },
          ],
        },
      ],
    });

  const logger = (done: boolean) => (
    <WorkoutLogger
      workout={logged(done)}
      unit="kg"
      error={false}
      finishing={false}
      onEdit={() => {}}
      onRemove={() => {}}
      onRetry={() => {}}
      onFinish={() => {}}
      onAddExercise={() => {}}
      focus={null}
      onFocusHandled={() => {}}
      lastTimes={noLastTimes}
      records={benchRecords}
    />
  );

  it('puts a star beside a set number once the set is ticked and beats the record, and only there', async () => {
    const view = await render(logger(false), { wrapper: Root });

    expect(screen.queryByTestId('best-yet-star', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByLabelText('Set 1, Up next')).toBeOnTheScreen();

    await view.rerender(logger(true));

    expect(screen.queryByLabelText('Set 1, Up next')).toBeNull();

    const setNumber = screen.getByLabelText('Set 1, best yet');

    expect(
      within(setNumber).getByTestId('best-yet-star', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(screen.getAllByTestId('best-yet-star', { includeHiddenElements: true })).toHaveLength(1);
    expect(screen.getByLabelText('Set 2')).toBeOnTheScreen();
    expect(screen.queryByText(/best yet/i)).toBeNull();
  });

  describe('the set number column', () => {
    const window = Dimensions.get('window');

    afterEach(async () => {
      await act(async () => {
        Dimensions.set({ window });
      });
    });

    it.each([
      { fontScale: 1, column: 'normal' },
      { fontScale: 2, column: 'large' },
    ] as const)(
      'keeps its fixed width and the star slot whether or not the set has a star (text size $fontScale)',
      async ({ fontScale, column }) => {
        Dimensions.set({ window: { ...window, fontScale } });

        const measure = (label: string) => {
          const cell = screen.getByLabelText(label);
          const slot = within(cell).getByTestId('best-yet-slot', { includeHiddenElements: true });

          return {
            cellWidth: StyleSheet.flatten(cell.props.style).width,
            slotWidth: StyleSheet.flatten(slot.props.style).width,
          };
        };

        const view = await render(logger(false), { wrapper: Root });

        const without = measure('Set 1, Up next');

        await view.rerender(logger(true));

        const withStar = measure('Set 1, best yet');

        expect(without.slotWidth).toBe(STAR_SIZE);
        expect(withStar.slotWidth).toBe(STAR_SIZE);
        expect(without.cellWidth).toEqual(expect.any(Number));
        expect(without.cellWidth).toBe(setColumn[column].width);
        expect(withStar.cellWidth).toBe(setColumn[column].width);
        expect(measure('Set 2')).toEqual(without);
      },
    );
  });
});
