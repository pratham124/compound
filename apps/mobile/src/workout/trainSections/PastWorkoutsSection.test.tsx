import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import { AccessibilityInfo } from 'react-native';

import { ownExercise, WithOwnExercise } from '../../exercises/OwnExerciseTestProvider.tsx';
import { currentStyle } from '../../testing/animatedStyle.ts';
import { PastWorkout, type PastWorkoutsState } from '../pastWorkouts.ts';
import { PastWorkoutsSection } from './PastWorkoutsSection.tsx';
import { ARRIVE_DELAY_MS } from './WorkoutDot.tsx';

let nextId = 0;

function workoutAt(startedAt: Date, exerciseIds: string[], minutes: number) {
  nextId += 1;

  return PastWorkout.parse({
    id: `00000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`,
    startedAt: startedAt.getTime(),
    finishedAt: startedAt.getTime() + minutes * 60_000,
    exerciseIds,
  });
}

const sundayBefore = workoutAt(new Date(2026, 10, 1, 23, 50), ['Pushups'], 40);

const history: PastWorkoutsState = {
  kind: 'ready',
  workouts: [
    workoutAt(new Date(2026, 10, 6, 18), ['Barbell_Squat', 'Pushups'], 48),
    workoutAt(new Date(2026, 10, 2, 0, 5), ['Pullups'], 95),
    sundayBefore,
  ],
};

async function renderSection(props: Partial<ComponentProps<typeof PastWorkoutsSection>> = {}) {
  await render(
    <PastWorkoutsSection past={history} onOpen={() => {}} onRetry={() => {}} {...props} />,
  );
}

const strip = () => screen.getAllByRole('image').map((day) => day.props['accessibilityLabel']);
const dots = () => screen.queryAllByTestId(/^dot-/).map((dot) => dot.props['testID']);
const rows = () => screen.queryAllByRole('button').map((row) => row.props['accessibilityLabel']);

beforeEach(() => {
  // Saturday 7 November 2026, as in the mockup.
  jest.useFakeTimers({ now: new Date(2026, 10, 7, 9) });
});

afterEach(() => {
  jest.useRealTimers();
});

it('shows Monday to Sunday with a dot on each workout day and today marked', async () => {
  await renderSection();

  expect(strip()).toEqual([
    'Monday, 1 workout',
    'Tuesday, no workout',
    'Wednesday, no workout',
    'Thursday, no workout',
    'Friday, 1 workout',
    'Saturday, today, no workout yet',
    'Sunday, still to come',
  ]);
  expect(dots()).toEqual(['dot-2026-11-02', 'dot-2026-11-06']);
  expect(screen.getByTestId('today-ring')).toBeOnTheScreen();
});

it('keeps the ring on today once it has a workout', async () => {
  jest.setSystemTime(new Date(2026, 10, 6, 21));
  await renderSection();

  expect(strip()[4]).toBe('Friday, today, 1 workout');
  expect(dots()).toContain('dot-2026-11-06');
  expect(screen.getByTestId('today-ring')).toBeOnTheScreen();
});

describe('the dot of a workout just finished', () => {
  const friday = workoutAt(new Date(2026, 10, 6, 18), ['Pushups'], 48);
  const monday = workoutAt(new Date(2026, 10, 2, 18), ['Pushups'], 48);
  const past: PastWorkoutsState = { kind: 'ready', workouts: [friday, monday] };
  const dot = (date: string) => currentStyle(screen.getByTestId(`dot-${date}`));
  const scaleOf = (date: string) => dot(date).transform?.[0]?.scale;

  function section(visible: boolean, onShown: () => void, shownPast = past) {
    return (
      <PastWorkoutsSection
        past={shownPast}
        onOpen={() => {}}
        onRetry={() => {}}
        arrival={{ id: friday.id, visible, onShown }}
      />
    );
  }

  it('waits until Train is showing, then fades in and grows once', async () => {
    const onShown = jest.fn();
    const { rerender } = await render(section(false, onShown));

    await act(() => jest.advanceTimersByTime(2000));
    expect(dot('2026-11-06').opacity).toBe(0);
    expect(dot('2026-11-02').opacity).toBe(1);
    expect(onShown).not.toHaveBeenCalled();

    await rerender(section(true, onShown));
    expect(onShown).toHaveBeenCalledTimes(1);
    await act(() => jest.advanceTimersByTime(ARRIVE_DELAY_MS + 40));
    expect(dot('2026-11-06').opacity).toBeGreaterThan(0);
    expect(dot('2026-11-06').opacity).toBeLessThan(1);
    expect(scaleOf('2026-11-06')).toBeGreaterThan(0.9);
    expect(scaleOf('2026-11-06')).toBeLessThan(1);

    await act(() => jest.advanceTimersByTime(300));
    expect(dot('2026-11-06').opacity).toBe(1);
    expect(scaleOf('2026-11-06')).toBe(1);
  });

  it('only fades in under Reduce Motion', async () => {
    const enabled = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);

    try {
      await render(section(true, () => {}));
      await act(() => jest.advanceTimersByTime(ARRIVE_DELAY_MS + 40));
      expect(dot('2026-11-06').opacity).toBeGreaterThan(0);
      expect(dot('2026-11-06').opacity).toBeLessThan(1);
      expect(scaleOf('2026-11-06')).toBe(1);
    } finally {
      enabled.mockResolvedValue(false);
    }
  });

  it('leaves the dot alone when the day already had a workout, and is done once Train shows', async () => {
    const morning = workoutAt(new Date(2026, 10, 6, 7), ['Pullups'], 30);
    const twoOnFriday: PastWorkoutsState = { kind: 'ready', workouts: [friday, morning] };
    const onShown = jest.fn();
    const { rerender } = await render(section(false, onShown, twoOnFriday));

    expect(dot('2026-11-06').opacity).toBe(1);
    expect(onShown).not.toHaveBeenCalled();

    await rerender(section(true, onShown, twoOnFriday));
    expect(dot('2026-11-06').opacity).toBe(1);
    expect(onShown).toHaveBeenCalledTimes(1);
  });

  it('keeps waiting while the finished workout has not been read yet', async () => {
    const onShown = jest.fn();

    await render(section(true, onShown, { kind: 'ready', workouts: [monday] }));
    expect(onShown).not.toHaveBeenCalled();
  });
});

it("lists only this week's workouts, newest first, with their count", async () => {
  await renderSection();

  expect(screen.getByText('2 workouts')).toBeOnTheScreen();
  expect(rows()).toEqual([
    'Friday, 2 exercises, 48 mins',
    'Monday, 1 exercise, 1 h 35 mins',
    'See all workouts',
  ]);
  expect(screen.getByText('Barbell Squat, Pushups')).toBeOnTheScreen();
  expect(screen.getByText('48 mins')).toBeOnTheScreen();
});

it('names a workout started from a routine day by that day, with its weekday and routine, and leaves an empty one as it was', async () => {
  const fromRoutine = PastWorkout.parse({
    ...workoutAt(new Date(2026, 10, 6, 18), ['Pullups'], 48),
    routineDay: {
      routineId: '01930000-0000-7000-8000-000000000001',
      dayId: '01930000-0000-7000-8000-000000000002',
      routineName: 'Upper/lower',
      dayName: 'Upper B',
    },
  });

  const empty = workoutAt(new Date(2026, 10, 2, 7), ['Pushups'], 30);

  await renderSection({ past: { kind: 'ready', workouts: [fromRoutine, empty] } });

  expect(rows()).toEqual([
    'Upper B, Friday, Upper/lower, 48 mins',
    'Monday, 1 exercise, 30 mins',
    'See all workouts',
  ]);
  expect(screen.getByText('Upper B')).toBeOnTheScreen();
  expect(screen.getByText('Fri, Upper/lower')).toBeOnTheScreen();
  expect(screen.getByText('Pushups')).toBeOnTheScreen();
});

it("names the person's own exercises, and one this phone doesn't have without its id", async () => {
  const missing = '01930000-0000-7000-8000-0000000000ff';
  const friday = workoutAt(new Date(2026, 10, 6, 18), [ownExercise.id, missing, 'Pushups'], 48);

  await render(
    <WithOwnExercise>
      <PastWorkoutsSection
        past={{ kind: 'ready', workouts: [friday] }}
        onOpen={() => {}}
        onRetry={() => {}}
      />
    </WithOwnExercise>,
  );

  expect(
    await screen.findByText('Landmine twist, Exercise unavailable, Pushups'),
  ).toBeOnTheScreen();
});

it("opens the calendar from See all workouts, and on a workout's day from its row", async () => {
  const open = jest.fn();

  await renderSection({ onOpen: open });
  await fireEvent.press(screen.getByRole('button', { name: 'See all workouts' }));
  expect(open).toHaveBeenLastCalledWith(null);
  await fireEvent.press(screen.getByRole('button', { name: /^Monday/ }));
  expect(open).toHaveBeenLastCalledWith('2026-11-02');
});

it('says so when this week has none, and still opens the calendar for earlier ones', async () => {
  await renderSection({ past: { kind: 'ready', workouts: [sundayBefore] } });

  expect(screen.getByText('No workouts this week.')).toBeOnTheScreen();
  expect(screen.getByText('0 workouts')).toBeOnTheScreen();
  expect(rows()).toEqual(['See all workouts']);
});

it('offers a retry, not an empty week, when the workouts could not be read', async () => {
  const retry = jest.fn();

  await renderSection({ past: { kind: 'failed' }, onRetry: retry });

  expect(screen.queryByText('No workouts this week.')).toBeNull();
  expect(screen.queryByLabelText(/no workout/)).toBeNull();
  await fireEvent.press(
    screen.getByRole('button', { name: 'Could not open past workouts. Retry' }),
  );
  expect(retry).toHaveBeenCalledTimes(1);
});
