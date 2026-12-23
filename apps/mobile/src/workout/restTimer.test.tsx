import * as Haptics from 'expo-haptics';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useCallback, useState, type ReactNode } from 'react';
import { AccessibilityInfo, AppState, Keyboard, type AppStateStatus } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { drawnProps } from '../testing/animatedProps.ts';
import { currentStyle } from '../testing/animatedStyle.ts';
import { colors } from '../theme/tokens.ts';
import { noLastTimes } from './lastTime.ts';
import { noPersonalRecords } from './personalRecords.ts';
import { Workout } from './workout.ts';
import { applyWorkoutEdit, type WorkoutEdit } from './workoutEdit.ts';
import { WorkoutLogger } from './WorkoutLogger.tsx';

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

const START = 1_000_000;

const set = (id: string) => ({ id, reps: '8', weight: '', unit: 'kg', done: false });

/** Sets 1 and 2 are the first exercise's, set 3 the second's. */
const threeSets = Workout.parse({
  id: '00000000-0000-4000-8000-000000000003',
  startedAt: START,
  finishedAt: null,
  exercises: [
    {
      id: '00000000-0000-4000-8000-000000000004',
      exerciseId: 'Pushups',
      sets: [
        set('00000000-0000-4000-8000-000000000005'),
        set('00000000-0000-4000-8000-000000000006'),
      ],
    },
    {
      id: '00000000-0000-4000-8000-000000000007',
      exerciseId: 'Pullups',
      sets: [set('00000000-0000-4000-8000-000000000008')],
    },
  ],
});

function Logger() {
  const [workout, setWorkout] = useState(threeSets);

  const edit = useCallback(
    (change: WorkoutEdit) => setWorkout((latest) => applyWorkoutEdit(latest, change) ?? latest),
    [],
  );

  return (
    <WorkoutLogger
      workout={workout}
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
    />
  );
}

/** Ticks a set, counting through the whole workout, or unticks it. */
function tick(number: number) {
  const checkbox = screen.getAllByRole('checkbox')[number - 1];

  if (checkbox === undefined) {
    throw new Error(`Set ${number} is missing`);
  }

  return fireEvent.press(checkbox);
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

const pass = (seconds: number) =>
  act(async () => {
    jest.advanceTimersByTime(seconds * 1000);
  });

const rest = () => screen.queryByRole('timer')?.props.accessibilityLabel ?? null;

let appStateListeners: ((state: AppStateStatus) => void)[] = [];

/** The phone locks, or another app opens. iOS pauses JS timers, so the clock moves on without any firing. */
function leaveAppFor(seconds: number) {
  AppState.currentState = 'background';
  jest.setSystemTime(Date.now() + seconds * 1000);
}

const returnToApp = () =>
  act(async () => {
    AppState.currentState = 'active';
    appStateListeners.forEach((listener) => listener('active'));
  });

beforeEach(() => {
  jest.useFakeTimers({ now: START });
  appStateListeners = [];
  AppState.currentState = 'active';

  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    appStateListeners.push(listener);

    return {
      remove: () => {
        appStateListeners = appStateListeners.filter((other) => other !== listener);
      },
    };
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('starts a two-minute rest when a set is ticked, counts it down, and Skip ends it early', async () => {
  await render(<Logger />, { wrapper: Root });
  expect(rest()).toBeNull();

  await tick(1);
  expect(rest()).toBe('Rest timer, 2 minutes left of 2 minutes');
  expect(screen.getByText('2:00')).toBeOnTheScreen();

  await pass(36);
  expect(rest()).toBe('Rest timer, 1 minute 24 seconds left of 2 minutes');
  expect(screen.getByText('1:24')).toBeOnTheScreen();

  await press('Skip rest');
  expect(rest()).toBeNull();
});

it('starts again from two minutes when the next set is ticked, and leaves the rest alone when a set is unticked', async () => {
  await render(<Logger />, { wrapper: Root });
  await tick(1);
  await pass(30);
  await tick(3);
  expect(rest()).toBe('Rest timer, 2 minutes left of 2 minutes');

  await pass(10);
  await tick(3);
  expect(rest()).toBe('Rest timer, 1 minute 50 seconds left of 2 minutes');
});

it('rests after the last set of an exercise while another has sets to do', async () => {
  await render(<Logger />, { wrapper: Root });
  await tick(1);
  await press('Skip rest');
  await tick(2);

  expect(rest()).toBe('Rest timer, 2 minutes left of 2 minutes');
});

it('does not rest after the last set of the workout, and ends the rest that was running', async () => {
  await render(<Logger />, { wrapper: Root });
  await tick(3);
  await tick(1);
  expect(rest()).not.toBeNull();

  await tick(2);
  expect(rest()).toBeNull();
});

it('adds and takes off 15 seconds', async () => {
  await render(<Logger />, { wrapper: Root });
  await tick(1);
  await pass(36);

  await press('15 seconds more');
  expect(rest()).toBe('Rest timer, 1 minute 39 seconds left of 2 minutes 15 seconds');

  await press('15 seconds less');
  await press('15 seconds less');
  expect(rest()).toBe('Rest timer, 1 minute 9 seconds left of 1 minute 45 seconds');
});

it('shows the right time left as soon as the app is back from the background', async () => {
  await render(<Logger />, { wrapper: Root });
  await tick(1);
  await pass(10);

  leaveAppFor(45);
  await returnToApp();

  expect(rest()).toBe('Rest timer, 1 minute 5 seconds left of 2 minutes');
});

it('puts the keyboard away when a set is ticked, because the timer sits behind it', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});

  await render(<Logger />, { wrapper: Root });
  await tick(1);

  expect(dismiss).toHaveBeenCalledTimes(1);
});

it('tells a screen reader the new time after 15 seconds more, because the clock is not what was tapped', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();

  await render(<Logger />, { wrapper: Root });
  await tick(1);
  await pass(36);
  await press('15 seconds more');

  expect(announce.mock.calls).toEqual([['1 minute 39 seconds left']]);
});

describe('the last ten seconds', () => {
  const { label, sand, sandLow, restLow } = colors.light;

  function rgba(hex: string) {
    const [red, green, blue] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

    return `rgba(${red}, ${green}, ${blue}, 1)`;
  }

  const shown = (clock: string) => ({
    clock: currentStyle(screen.getByText(clock)).color,
    sand: drawnProps('sand-top').fill,
  });

  const usual = { clock: rgba(label), sand: rgba(sand) };
  const warm = { clock: rgba(restLow), sand: rgba(sandLow) };

  it('warms the clock and the sand from 0:10, and cools them when 15 seconds more goes back above it', async () => {
    await render(<Logger />, { wrapper: Root });
    await tick(1);
    await pass(109.5);
    expect(shown('0:11')).toEqual(usual);

    await pass(0.5);
    await pass(0.4);
    expect(shown('0:10')).toEqual(warm);

    await press('15 seconds more');
    await pass(0.4);
    expect(shown('0:25')).toEqual(usual);
  });

  it('switches at once under Reduce Motion', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);

    await render(<Logger />, { wrapper: Root });
    await tick(1);
    await pass(110.02);

    expect(shown('0:10')).toEqual(warm);
  });
});

describe('when the rest is over', () => {
  function watchFeedback() {
    jest.spyOn(Haptics, 'impactAsync').mockResolvedValue();
    // React Native's Jest setup already makes this a mock, so spyOn returns it with earlier tests' calls.
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();

    return { notify: jest.spyOn(Haptics, 'notificationAsync').mockResolvedValue(), announce };
  }

  it('buzzes once, tells a screen reader and takes the timer away', async () => {
    const { notify, announce } = watchFeedback();

    await render(<Logger />, { wrapper: Root });
    await tick(1);
    await pass(119);
    expect(rest()).toBe('Rest timer, 1 second left of 2 minutes');
    expect(notify).not.toHaveBeenCalled();

    await pass(1);
    expect(rest()).toBeNull();
    expect(notify.mock.calls).toEqual([[Haptics.NotificationFeedbackType.Success]]);
    expect(announce.mock.calls).toEqual([['Rest over']]);
  });

  it.each([
    { first: 'the return', order: [returnToApp] },
    { first: 'the paused timer', order: [() => pass(1), returnToApp] },
  ])('stays silent if it ended while the app was away ($first comes first)', async ({ order }) => {
    const { notify } = watchFeedback();

    await render(<Logger />, { wrapper: Root });
    await tick(1);
    leaveAppFor(150);

    for (const step of order) {
      await step();
    }

    expect(rest()).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });

  it.each(['Skip rest', '15 seconds less', 'Finish'])(
    'stays silent when %s ends it early',
    async (button) => {
      const { notify } = watchFeedback();

      await render(<Logger />, { wrapper: Root });
      await tick(1);
      await pass(110);
      await press(button);
      expect(rest()).toBeNull();

      await pass(60);
      expect(notify).not.toHaveBeenCalled();
    },
  );
});
