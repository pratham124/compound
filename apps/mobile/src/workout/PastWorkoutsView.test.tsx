import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import type { ComponentProps } from 'react';
import { AccessibilityInfo, Dimensions, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { createGestureController } from 'react-native-gesture-handler/jest-utils';

import { ownExercise, WithOwnExercise } from '../exercises/OwnExerciseTestProvider.tsx';
import { currentStyle } from '../testing/animatedStyle.ts';
import { colors } from '../theme/tokens.ts';
import { MONTH_PAN_TEST_ID } from './MonthFlip.tsx';
import {
  DayKey,
  monthOf,
  stepMonth,
  PastWorkout,
  type Month,
  type PastWorkoutsState,
} from './pastWorkouts.ts';
import { PastWorkouts } from './PastWorkoutsView.tsx';
import { Workout, WorkoutRoutineDay, type WorkoutId } from './workout.ts';

// Saturday 7 November 2026, as in the mockup.
const now = new Date(2026, 10, 7, 9);

let nextId = 0;

function uuid() {
  nextId += 1;

  return `00000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`;
}

type LoggedSet = { weight: string; reps: string; unit?: 'kg' | 'lb'; done?: boolean };

function logged(startedAt: Date, exercises: Record<string, LoggedSet[]>, minutes = 45) {
  return Workout.parse({
    id: uuid(),
    startedAt: startedAt.getTime(),
    finishedAt: startedAt.getTime() + minutes * 60_000,
    exercises: Object.entries(exercises).map(([exerciseId, sets]) => ({
      id: uuid(),
      exerciseId,
      sets: sets.map((set) => ({ id: uuid(), unit: 'kg', done: true, ...set })),
    })),
  });
}

const fridayEvening = logged(new Date(2026, 10, 6, 18, 5), {
  Pushups: [
    { weight: '', reps: '20' },
    { weight: '22', reps: '12', unit: 'lb' },
    { weight: '50', reps: '1', done: false },
  ],
  Barbell_Squat: [{ weight: '100', reps: '5' }],
});

const saved = [
  fridayEvening,
  logged(new Date(2026, 10, 6, 7), { Pullups: [{ weight: '', reps: '8' }] }),
  logged(new Date(2026, 10, 2, 18), { Barbell_Deadlift: [{ weight: '140', reps: '3' }] }),
  logged(new Date(2026, 9, 30, 18), { Pushups: [{ weight: '', reps: '15' }] }),
  logged(new Date(2026, 8, 14, 18), { Pushups: [{ weight: '', reps: '10' }] }),
];

function pastOf(workouts: readonly Workout[]): PastWorkoutsState {
  return {
    kind: 'ready',
    workouts: workouts.map((workout) =>
      PastWorkout.parse({
        ...workout,
        exerciseIds: workout.exercises.map((exercise) => exercise.exerciseId),
      }),
    ),
  };
}

const history = pastOf(saved);

const find = async (id: WorkoutId) => saved.find((workout) => workout.id === id) ?? null;

async function renderCalendar(props: Partial<ComponentProps<typeof PastWorkouts>> = {}) {
  await render(
    <GestureHandlerRootView>
      <PastWorkouts
        past={history}
        now={now}
        unit="kg"
        initialDay={null}
        find={find}
        onRetry={() => {}}
        onEdit={() => {}}
        {...props}
      />
    </GestureHandlerRootView>,
  );
}

const dots = () => screen.queryAllByTestId(/^dot-/).map((dot) => dot.props['testID']);
const previous = () => screen.getByRole('button', { name: 'Previous month' });
const next = () => screen.getByRole('button', { name: 'Next month' });
const day = (name: string) => screen.getByRole('button', { name });

it("shows this month with a dot on each workout day and the month's workout count", async () => {
  await renderCalendar();

  expect(screen.getByRole('header', { name: 'November 2026' })).toBeOnTheScreen();
  expect(screen.getByText('3 workouts')).toBeOnTheScreen();
  expect(dots()).toEqual(['dot-2026-11-02', 'dot-2026-11-06']);
  expect(day('6 November, 2 workouts')).toBeOnTheScreen();
  expect(day('7 November, today, no workout')).toBeOnTheScreen();
});

it('steps back month by month to the first workout, forward to this month, and no further', async () => {
  await renderCalendar();
  expect(next()).toBeDisabled();

  await fireEvent.press(previous());
  expect(await screen.findByRole('header', { name: 'October 2026' })).toBeOnTheScreen();
  expect(screen.getByText('1 workout')).toBeOnTheScreen();
  expect(dots()).toEqual(['dot-2026-10-30']);

  await fireEvent.press(previous());
  expect(await screen.findByRole('header', { name: 'September 2026' })).toBeOnTheScreen();
  expect(screen.getByText('1 workout')).toBeOnTheScreen();
  expect(previous()).toBeDisabled();

  await fireEvent.press(next());
  await fireEvent.press(next());
  expect(await screen.findByRole('header', { name: 'November 2026' })).toBeOnTheScreen();
  expect(next()).toBeDisabled();
});

it('tells a screen reader which month it stepped to', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

  await renderCalendar();
  await fireEvent.press(previous());

  await waitFor(() => expect(announce).toHaveBeenCalledWith('October 2026, 1 workout'));
});

const monthKey = (year: number, monthIndex: number) => monthOf(new Date(year, monthIndex, 1));
const SEPTEMBER = monthKey(2026, 8);
const JULY = monthKey(2026, 6);
const AUGUST = monthKey(2026, 7);
const OCTOBER = monthKey(2026, 9);
const NOVEMBER = monthKey(2026, 10);

const hidden = { includeHiddenElements: true };
const height = () => StyleSheet.flatten(screen.getByTestId('month-flip').props['style']).height;

const styleOf = (testID: string) => currentStyle(screen.getByTestId(testID, hidden));

type Move = Partial<{ translateY: number; perspective: number; rotateX: string; scale: number }>;

const movesOf = (month: Month): Move[] => styleOf(`month-sheet-${month}`).transform;

const perspective = (month: Month) =>
  movesOf(month).find((move) => move.perspective !== undefined)?.perspective ?? 0;

/** Degrees a month's sheet has swung up around its top edge: 0 is flat, 90 edge-on. */
const angle = (month: Month) =>
  Number.parseFloat(movesOf(month).find((move) => move.rotateX !== undefined)?.rotateX ?? '');

/** How far the flip has gone past a month, 0 to 1, worked back from its angle. */
const turned = (month: Month) => (1.65 - Math.sqrt(1.65 ** 2 - (2.6 * angle(month)) / 90)) / 1.3;

/** Where the bottom edge of a month's sheet is drawn, in calendar heights below its top. */
function bottomEdge(month: Month) {
  const radians = (angle(month) * Math.PI) / 180;

  return Math.cos(radians) / (1 - (height() * Math.sin(radians)) / perspective(month));
}

const scale = (month: Month) => movesOf(month).find((move) => move.scale !== undefined)?.scale;
const isDrawn = (month: Month) => styleOf(`month-sheet-${month}`).opacity > 0;
const shade = (month: Month) => styleOf(`month-shade-${month}`).opacity;
const backing = () => styleOf('pad-backing').opacity;
const shownMonth = (name: string) => screen.queryByRole('header', { name });
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));

/** Longer than a flip takes to settle. */
const SETTLED_MS = 1500;

/** Drags the calendar sideways by `x` points, right being positive. */
async function drag(x: number) {
  const pan = createGestureController(MONTH_PAN_TEST_ID);
  let at = x;

  await act(() => {
    pan.begin();
    pan.activate({ translationX: 0, translationY: 0 });
    pan.update({ translationX: x, translationY: 0 });
  });
  // One frame, so the drag is drawn before the finger lifts.
  await wait(16);

  return {
    moveTo: async (further: number) => {
      at = further;
      await act(() => pan.update({ translationX: at, translationY: 0 }));
      await wait(16);
    },
    letGo: async (velocityX = 0) => {
      await act(() => pan.end({ translationX: at, translationY: 0, velocityX, velocityY: 0 }));
      // The step comes back from the UI thread a tick later, so without this a wrong one would go unseen.
      await wait(16);
    },
    lose: async () => {
      await act(() =>
        pan.cancel({ translationX: at, translationY: 0, velocityX: 0, velocityY: 0 }),
      );
      await wait(16);
    },
  };
}

describe('flipping the calendar', () => {
  // The test window is 750 points wide, so a swipe of 318 is just past the 0.42 it takes to flip.
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('rests with only this month drawn, flat and unshaded, and nothing else in the way', async () => {
    await renderCalendar();

    expect([OCTOBER, NOVEMBER].map(isDrawn)).toEqual([false, true]);
    expect([angle(NOVEMBER), scale(NOVEMBER)]).toEqual([0, 1]);
    expect([shade(NOVEMBER), backing()]).toEqual([0, 0]);
    expect(screen.getByTestId(`month-sheet-${OCTOBER}`, hidden).props['pointerEvents']).toBe(
      'none',
    );
  });

  it('goes back by swinging the earlier month down around its top edge onto this one', async () => {
    await renderCalendar();
    await fireEvent.press(previous());
    await wait(60);

    const early = angle(OCTOBER);

    expect(early).toBeGreaterThan(45);
    expect(early).toBeLessThan(90);
    expect(angle(NOVEMBER)).toBe(0);
    expect(isDrawn(NOVEMBER)).toBe(true);

    await wait(80);
    expect(angle(OCTOBER)).toBeLessThan(early);
    expect([OCTOBER, NOVEMBER].map(isDrawn)).toEqual([true, true]);

    await wait(SETTLED_MS);
    expect([angle(OCTOBER), shade(OCTOBER)]).toEqual([0, 0]);
    expect([OCTOBER, NOVEMBER].map(isDrawn)).toEqual([true, false]);
  });

  it('goes forward by swinging this month up around its top edge, off the later one', async () => {
    await renderCalendar();
    await fireEvent.press(previous());
    await wait(SETTLED_MS);
    await fireEvent.press(next());
    await wait(60);

    const early = angle(OCTOBER);

    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(90);
    expect(angle(NOVEMBER)).toBe(0);
    expect([OCTOBER, NOVEMBER].map(isDrawn)).toEqual([true, true]);

    await wait(80);
    expect(angle(OCTOBER)).toBeGreaterThan(early);

    await wait(SETTLED_MS);
    expect([OCTOBER, NOVEMBER].map(isDrawn)).toEqual([false, true]);
  });

  it('turns the sheet on its top edge in perspective, seen from the hinge so it is edge-on at 90 degrees', async () => {
    await renderCalendar();
    await drag(300);

    // 300 of 750 points back leaves October 0.6 of a turn up.
    expect(turned(OCTOBER)).toBeCloseTo(0.6);
    expect(angle(OCTOBER)).toBeCloseTo(68.04);
    expect(movesOf(OCTOBER)).toEqual([
      { translateY: -height() / 2 },
      { perspective: Math.max(2200, height() * 5.5) },
      { rotateX: expect.any(String) },
      { scale: 1 },
      { translateY: height() / 2 },
    ]);
  });

  it('lifts and lightens the sheet underneath as it is uncovered, and shades the one turning', async () => {
    await renderCalendar();
    await drag(75);
    // November is 0.1 covered, then 0.4.
    expect(scale(NOVEMBER)).toBeCloseTo(0.9985, 4);
    expect(shade(NOVEMBER)).toBeCloseTo(0.022, 4);

    await drag(225);
    expect(scale(NOVEMBER)).toBeCloseTo(0.994, 4);
    expect(shade(NOVEMBER)).toBeCloseTo(0.088, 4);
    expect(shade(OCTOBER)).toBeCloseTo((0.12 * 68.04) / 75, 4);
  });

  it('fades the turning sheet only as it goes edge-on, and never cuts it off', async () => {
    const opacity = () => styleOf(`month-sheet-${OCTOBER}`).opacity;

    await renderCalendar();
    // 79 degrees.
    const swipe = await drag(180);

    expect(opacity()).toBe(1);
    // 86.27 degrees, then nearly gone.
    await swipe.moveTo(75);
    expect(opacity()).toBeCloseTo((90 - 86.265) / 10, 4);
    await swipe.moveTo(1);
    expect(opacity()).toBeGreaterThan(0);
    expect(opacity()).toBeLessThan(0.02);
  });

  /** How far October turns in each frame, out of a full turn and up being positive, until it stops at `end`. */
  async function framesOfOctober(end: number) {
    const steps: number[] = [];
    let last = turned(OCTOBER);

    for (let frame = 0; frame < 70 && angle(OCTOBER) !== end; frame += 1) {
      await wait(16);
      const now = turned(OCTOBER);

      steps.push(now - last);
      last = now;
    }

    return steps;
  }

  it('takes 540 ms from a tap, half way at half time, lifting off as gently as it lands', async () => {
    await renderCalendar();
    await fireEvent.press(previous());
    await wait(272);
    expect(turned(OCTOBER)).toBeGreaterThan(0.44);
    expect(turned(OCTOBER)).toBeLessThan(0.56);
    // Turned evenly, its edge would have only a fifth of its travel showing by now.
    expect(1 - bottomEdge(OCTOBER)).toBeGreaterThan(0.3);

    await wait(SETTLED_MS);
    await fireEvent.press(next());
    const steps = await framesOfOctober(90);

    expect(steps.length).toBeGreaterThanOrEqual(33);
    expect(steps.length).toBeLessThanOrEqual(36);
    expect(Math.max(...steps.slice(0, 3))).toBeLessThan(0.02);
    expect(Math.max(...steps.slice(-3))).toBeLessThan(0.02);
  });

  it('crosses the screen evenly both ways, without dropping over the day below', async () => {
    async function edgeSteps() {
      const steps: number[] = [];
      let last = bottomEdge(OCTOBER);

      for (let frame = 0; frame < 40; frame += 1) {
        await wait(16);
        const now = bottomEdge(OCTOBER);

        expect(now).toBeLessThan(1.02);
        steps.push(Math.abs(now - last));
        last = now;
      }

      return steps;
    }

    await renderCalendar();
    await fireEvent.press(previous());
    const down = Math.max(...(await edgeSteps()));

    await fireEvent.press(next());
    const up = Math.max(...(await edgeSteps()));

    // A twelfth of the calendar's height in one frame at most, and no more one way than the other.
    expect(Math.max(down, up)).toBeLessThan(1 / 12);
    expect(Math.abs(down - up)).toBeLessThan(0.01);
  });

  it('carries on at the speed of the finger that let go, up to a calm limit', async () => {
    await renderCalendar();
    await (await drag(400)).letGo(0);
    const [fromStill = 0] = await framesOfOctober(0);

    // 2 months a second, which is 0.032 of a turn each frame.
    await (await drag(-400)).letGo(-1500);
    const [fromFlick = 0] = await framesOfOctober(90);

    await (await drag(400)).letGo(9000);
    const hard = await framesOfOctober(0);

    expect(fromStill).toBeGreaterThan(-0.025);
    expect(fromFlick).toBeGreaterThan(0.028);
    expect(fromFlick).toBeLessThan(0.05);
    expect(Math.min(...hard)).toBeGreaterThan(-0.07);
  });

  it('keeps moving when tapped again part way, with no stop and no jerk', async () => {
    await renderCalendar();
    await fireEvent.press(previous());
    await wait(224);
    const before = turned(OCTOBER);

    await wait(16);
    const step = before - turned(OCTOBER);

    await fireEvent.press(previous());
    const [first = 0, second = 0] = await framesOfOctober(0);

    expect(step).toBeGreaterThan(0.03);
    expect(-(first + second) / 2).toBeGreaterThan(step * 0.6);
    expect(-Math.min(first, second)).toBeLessThan(step * 1.6);
  });

  it('slows, turns and comes back when the other arrow is tapped mid-flip, never stopping dead', async () => {
    await renderCalendar();
    await fireEvent.press(previous());
    await wait(224);
    const before = turned(OCTOBER);

    await wait(16);
    const step = turned(OCTOBER) - before;

    await fireEvent.press(next());
    const steps = await framesOfOctober(90);
    const jerks = steps.map((now, index) => Math.abs(now - (steps[index - 1] ?? step)));

    // Still coming down at first, then up.
    expect(step).toBeLessThan(-0.03);
    expect(steps[0]).toBeLessThan(step * 0.5);
    expect(Math.max(...steps)).toBeGreaterThan(0.02);
    expect(Math.max(...jerks)).toBeLessThan(Math.abs(step) / 2);
    await wait(SETTLED_MS);
    expect(shownMonth('November 2026')).toBeOnTheScreen();
  });

  it('flips when let go past 0.42 of the width, with one light tap', async () => {
    const impact = jest.spyOn(Haptics, 'impactAsync').mockResolvedValue();

    await renderCalendar();
    impact.mockClear();
    await (await drag(318)).letGo();

    expect(impact).toHaveBeenCalledTimes(1);
    // It swings on from where the finger left it.
    expect(angle(OCTOBER)).toBeGreaterThan(40);
    await wait(SETTLED_MS);
    expect(angle(OCTOBER)).toBe(0);
    expect(shownMonth('October 2026')).toBeOnTheScreen();
  });

  it('falls back when let go sooner', async () => {
    await renderCalendar();
    await (await drag(312)).letGo();
    await wait(SETTLED_MS);
    expect(shownMonth('November 2026')).toBeOnTheScreen();
    expect([OCTOBER, NOVEMBER].map(isDrawn)).toEqual([false, true]);
  });

  it('flips on a short flick, and stays when a long drag is flicked back', async () => {
    await renderCalendar();
    await (await drag(400)).letGo(-600);
    await wait(SETTLED_MS);
    expect(shownMonth('November 2026')).toBeOnTheScreen();

    await (await drag(40)).letGo(600);
    await wait(SETTLED_MS);
    expect(shownMonth('October 2026')).toBeOnTheScreen();
  });

  it('lifts the current month a little over a blank sheet, harder the further it is pulled, and drops it', async () => {
    await renderCalendar();
    const gentle = await drag(-150);

    expect(angle(NOVEMBER)).toBeCloseTo(8.57, 1);
    expect(backing()).toBe(1);
    await gentle.letGo();
    await wait(SETTLED_MS);
    expect([angle(NOVEMBER), backing()]).toEqual([0, 0]);

    const hard = await drag(-700);

    // Nearly five times the pull, but only twice the lift.
    expect(angle(NOVEMBER)).toBeCloseTo(14.56, 1);
    await hard.letGo(-2000);
    await wait(SETTLED_MS);
    expect(shownMonth('November 2026')).toBeOnTheScreen();
    expect(angle(NOVEMBER)).toBe(0);
  });

  it('lifts the first month the same way, since nothing comes before it', async () => {
    await renderCalendar({ initialDay: DayKey.parse('2026-09-14') });
    const hard = await drag(700);

    expect(angle(SEPTEMBER)).toBeCloseTo(14.56, 1);
    expect(isDrawn(SEPTEMBER)).toBe(true);
    expect(backing()).toBe(1);
    await hard.letGo(2000);
    await wait(SETTLED_MS);
    expect(shownMonth('September 2026')).toBeOnTheScreen();
    expect([angle(SEPTEMBER), backing()]).toEqual([0, 0]);
  });

  it('never shows the next sheet as one falls flat, however hard it is flicked down', async () => {
    await renderCalendar();
    const pulled = await drag(-40);
    await pulled.letGo(6000);

    for (let frame = 0; frame < 40; frame += 1) {
      await wait(16);
      expect(isDrawn(OCTOBER)).toBe(false);
    }
  });

  it('falls back when the system takes the touch away', async () => {
    await renderCalendar();
    await (await drag(500)).lose();
    await wait(SETTLED_MS);
    expect(shownMonth('November 2026')).toBeOnTheScreen();
    expect([OCTOBER, NOVEMBER].map(isDrawn)).toEqual([false, true]);
  });

  it('settles on the last month asked for when tapped again mid-flip', async () => {
    await renderCalendar();
    await fireEvent.press(previous());
    await wait(60);
    const before = angle(OCTOBER);

    await fireEvent.press(previous());
    await wait(16);
    // It carries on from there: no jump back to the start, nor straight to flat.
    expect(angle(OCTOBER)).toBeLessThan(before);
    expect(angle(OCTOBER)).toBeGreaterThan(before - 40);

    await wait(60);
    await fireEvent.press(next());
    await wait(SETTLED_MS);
    expect(shownMonth('October 2026')).toBeOnTheScreen();
    expect([SEPTEMBER, OCTOBER, NOVEMBER].map(isDrawn)).toEqual([false, true, false]);
  });

  it('can be caught mid-flip without a jump', async () => {
    await renderCalendar();
    await fireEvent.press(previous());
    await wait(80);
    const before = angle(OCTOBER);

    await drag(0);
    expect(angle(OCTOBER)).toBeCloseTo(before, 0);
    await wait(200);
    expect(angle(OCTOBER)).toBeCloseTo(before, 0);
  });

  it('can be caught as it drops back at the last month, without a jump', async () => {
    await renderCalendar();
    await (await drag(-700)).letGo();
    await wait(48);
    const before = angle(NOVEMBER);

    expect(before).toBeGreaterThan(2);
    await drag(0);
    expect(angle(NOVEMBER)).toBeCloseTo(before, 0);
  });

  /** Every month from April to November, so there are months to step to that have no sheet yet. */
  const longHistory = pastOf([...saved, logged(new Date(2026, 3, 9, 18), {})]);

  const sheets = () =>
    screen.getAllByTestId(/^month-sheet-/, hidden).map((sheet) => sheet.props['testID']);

  const sheetsOf = (...months: Month[]) => months.map((month) => `month-sheet-${month}`);

  it('starts turning a built sheet as an arrow is tapped, and changes the screen only once it lands', async () => {
    const impact = jest.spyOn(Haptics, 'impactAsync').mockResolvedValue();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await renderCalendar({ past: longHistory, initialDay: DayKey.parse('2026-10-30') });
    const atRest = sheets();

    expect(atRest).toEqual(sheetsOf(NOVEMBER, OCTOBER, SEPTEMBER));
    impact.mockClear();
    announce.mockClear();
    await fireEvent.press(previous());
    expect(impact).toHaveBeenCalledTimes(1);

    await wait(32);
    expect(angle(SEPTEMBER)).toBeLessThan(90);

    while (angle(SEPTEMBER) > 1) {
      expect(sheets()).toEqual(atRest);
      expect(shownMonth('October 2026')).toBeOnTheScreen();
      expect(announce).not.toHaveBeenCalled();
      await wait(16);
    }

    await wait(SETTLED_MS);
    expect(shownMonth('September 2026')).toBeOnTheScreen();
    expect(sheets()).toEqual(sheetsOf(OCTOBER, SEPTEMBER, AUGUST));
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('builds the next sheet at once when quick taps go past the ones there are, so no gap shows', async () => {
    await renderCalendar({ past: longHistory, initialDay: DayKey.parse('2026-10-30') });
    await fireEvent.press(previous());
    await wait(80);
    await fireEvent.press(previous());
    await wait(80);
    await fireEvent.press(previous());
    expect(sheets()).toContain(`month-sheet-${JULY}`);

    while (angle(JULY) > 1) {
      const mounted = sheets();

      const flatUnderneath = [OCTOBER, SEPTEMBER, AUGUST].filter(
        (month) => mounted.includes(`month-sheet-${month}`) && isDrawn(month),
      );

      expect(flatUnderneath).not.toEqual([]);
      await wait(16);
    }

    await wait(SETTLED_MS);
    expect(shownMonth('July 2026')).toBeOnTheScreen();
    expect(sheets()).toEqual(sheetsOf(AUGUST, JULY, stepMonth(JULY, -1)));
  });

  it('turns around when the other arrow is tapped mid-flip, even from the last month', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await renderCalendar();
    announce.mockClear();
    await fireEvent.press(previous());
    await wait(60);
    await fireEvent.press(next());
    await wait(SETTLED_MS);

    expect(shownMonth('November 2026')).toBeOnTheScreen();
    expect([OCTOBER, NOVEMBER].map(isDrawn)).toEqual([false, true]);
    expect(announce).not.toHaveBeenCalled();
  });

  it('does nothing, with no haptic, on an arrow that has nowhere to go', async () => {
    const impact = jest.spyOn(Haptics, 'impactAsync').mockResolvedValue();

    await renderCalendar();
    impact.mockClear();
    await fireEvent.press(next());
    await wait(60);

    expect(angle(NOVEMBER)).toBe(0);
    expect(impact).not.toHaveBeenCalled();
  });

  it('follows a second swipe made before the first has landed', async () => {
    await renderCalendar();
    await (await drag(400)).letGo();
    await wait(190);
    expect(shownMonth('November 2026')).toBeOnTheScreen();

    const second = await drag(20);

    await second.moveTo(450);
    expect(angle(SEPTEMBER)).toBeLessThan(80);
    await second.letGo();
    await wait(SETTLED_MS);
    expect(shownMonth('September 2026')).toBeOnTheScreen();
  });

  it('builds the sheet a flick is heading for when it was caught too early to need it', async () => {
    await renderCalendar();
    await fireEvent.press(previous());
    await wait(150);
    // Still nearer November as it's caught, then dragged past October and flicked on.
    expect(angle(OCTOBER)).toBeGreaterThan(45);
    await (await drag(700)).letGo(900);

    expect(sheets()).toContain(`month-sheet-${SEPTEMBER}`);
    await wait(SETTLED_MS);
    expect(shownMonth('September 2026')).toBeOnTheScreen();
  });

  it('leaves the day alone when a tap reaches the month underneath mid-flip', async () => {
    await renderCalendar();
    await fireEvent.press(previous());
    await wait(60);
    await fireEvent.press(day('2 November, 1 workout'));

    expect(day('6 November, 2 workouts')).toBeSelected();
    await wait(SETTLED_MS);
    expect(shownMonth('October 2026')).toBeOnTheScreen();
    await fireEvent.press(day('30 October, 1 workout'));
    expect(day('30 October, 1 workout')).toBeSelected();
  });

  /** Two ways to have a sheet on its way back to the month it left, November, with nothing else to land on. */
  const returns = [
    {
      way: 'a flip turned around',
      start: async () => {
        await fireEvent.press(previous());
        await wait(240);
        await fireEvent.press(next());
        await wait(112);
      },
    },
    {
      way: 'a short swipe let go',
      start: async () => {
        await (await drag(312)).letGo();
        await wait(48);
      },
    },
  ];

  it.each(returns)(
    'leaves the day alone, with no tick, while $way falls back',
    async ({ start }) => {
      const tick = jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue();

      await renderCalendar();
      await start();
      tick.mockClear();
      expect(isDrawn(OCTOBER)).toBe(true);
      await fireEvent.press(day('2 November, 1 workout'));
      expect(day('6 November, 2 workouts')).toBeSelected();
      expect(tick).not.toHaveBeenCalled();

      await wait(SETTLED_MS);
      await fireEvent.press(day('2 November, 1 workout'));
      expect(day('2 November, 1 workout')).toBeSelected();
      expect(tick).toHaveBeenCalledTimes(1);
    },
  );

  it('leaves the day alone while a finger holds a sheet up', async () => {
    await renderCalendar();
    await drag(200);
    await fireEvent.press(day('2 November, 1 workout'));

    expect(day('6 November, 2 workouts')).toBeSelected();
  });

  it.each(returns)(
    'carries on from the speed it has when tapped as $way falls back',
    async ({ start }) => {
      await renderCalendar();
      await start();
      const before = turned(OCTOBER);

      await wait(16);
      const step = turned(OCTOBER) - before;

      await fireEvent.press(previous());
      const [first = 0] = await framesOfOctober(0);

      // Still going up when tapped, and it slows before it comes down. Started afresh, it would stop dead.
      expect(step).toBeGreaterThan(0.02);
      expect(first).toBeGreaterThan(step * 0.4);
      await wait(SETTLED_MS);
      expect(shownMonth('October 2026')).toBeOnTheScreen();
    },
  );

  it('keeps swiping by the width it had when a layout reports none', async () => {
    await renderCalendar();
    await fireEvent(screen.getByTestId('month-flip'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 0, height: 0 } },
    });
    await drag(300);

    expect(turned(OCTOBER)).toBeCloseTo(0.6);
  });

  it('has no opacity over the turning sheets', async () => {
    await renderCalendar();
    await fireEvent.press(previous());
    await wait(60);

    expect(currentStyle(screen.getByTestId('month-flip')).opacity).toBeUndefined();
  });

  describe('under Reduce Motion', () => {
    let enabled: jest.SpiedFunction<typeof AccessibilityInfo.isReduceMotionEnabled>;

    beforeEach(() => {
      enabled = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    });

    afterEach(() => {
      enabled.mockResolvedValue(false);
    });

    const fade = () => currentStyle(screen.getByTestId('month-flip')).opacity;

    it('changes the month in place with a short fade, turning nothing', async () => {
      await renderCalendar();
      await fireEvent.press(previous());
      await wait(50);

      expect([angle(OCTOBER), scale(OCTOBER)]).toEqual([0, 1]);
      expect([OCTOBER, NOVEMBER].map(isDrawn)).toEqual([true, false]);
      expect(fade()).toBeLessThan(1);
      await wait(200);
      expect(fade()).toBe(1);
    });

    it('holds still under the finger, then fades', async () => {
      await renderCalendar();
      const swipe = await drag(400);

      expect([angle(NOVEMBER), scale(NOVEMBER)]).toEqual([0, 1]);
      expect([OCTOBER, NOVEMBER].map(isDrawn)).toEqual([false, true]);
      await swipe.letGo();
      expect(shownMonth('October 2026')).toBeOnTheScreen();
      await wait(16);
      expect(angle(OCTOBER)).toBe(0);
      expect(fade()).toBeLessThan(1);
    });
  });
});

it('keeps the same arrow buttons through a flip, so a screen reader keeps its place', async () => {
  await renderCalendar();
  const button = previous();

  await fireEvent.press(button);
  expect(await screen.findByRole('header', { name: 'October 2026' })).toBeOnTheScreen();
  expect(previous()).toBe(button);
});

it('already shows the day a neighbouring month will open on', async () => {
  await renderCalendar({ initialDay: DayKey.parse('2026-10-30') });

  expect(screen.getByRole('button', { name: '6 November, 2 workouts', ...hidden })).toBeSelected();
});

it('ticks when another day is picked, not when the day already picked is tapped again', async () => {
  const tick = jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue();

  await renderCalendar();
  tick.mockClear();
  await fireEvent.press(day('6 November, 2 workouts'));
  expect(tick).not.toHaveBeenCalled();
  await fireEvent.press(day('2 November, 1 workout'));
  expect(tick).toHaveBeenCalledTimes(1);
});

const EVENING = '6:05 PM, 45 mins, 3 sets, 2 exercises';
const MORNING = '7:00 AM, 45 mins, 1 set, 1 exercise';
const workoutRow = (name: string) => screen.getByRole('button', { name });

it('opens on the newest workout day, with each workout closed to its time, exercises, length and sets', async () => {
  await renderCalendar();
  const shown = within(await screen.findByLabelText('Workouts on Friday, 6 November'));

  expect(day('6 November, 2 workouts')).toBeSelected();
  expect(workoutRow(EVENING)).toBeCollapsed();
  expect(workoutRow(MORNING)).toBeCollapsed();

  for (const text of ['6:05 PM', 'Pushups, Barbell Squat', '3 sets', '7:00 AM', 'Pullups']) {
    expect(shown.getByText(text)).toBeOnTheScreen();
  }

  expect(shown.queryByLabelText(/set 1/)).toBeNull();
});

it('opens one workout to its exercises and ticked sets in the display unit, and closes it again', async () => {
  await renderCalendar();
  await screen.findByLabelText('Workouts on Friday, 6 November');
  await fireEvent.press(workoutRow(EVENING));

  expect(workoutRow(EVENING)).toBeExpanded();
  expect(screen.getAllByTestId('workout-chevron')[0]).toHaveStyle({
    transform: [{ rotate: '90deg' }],
  });
  // 22 lb is 10 kg to the nearest 0.5, and the unticked 50 kg set is left out.
  expect(
    screen.getByLabelText('Pushups, set 1, bodyweight for 20 reps, set 2, 10 kg for 12 reps'),
  ).toBeOnTheScreen();
  expect(screen.getByLabelText('Barbell Squat, set 1, 100 kg for 5 reps')).toBeOnTheScreen();
  expect(screen.getByText('10 kg × 12')).toBeOnTheScreen();
  // The exercises are listed right below now, so the line that previewed them goes.
  expect(screen.queryByText('Pushups, Barbell Squat')).toBeNull();
  // The other workout stays as it was.
  expect(workoutRow(MORNING)).toBeCollapsed();
  expect(screen.queryByLabelText(/^Pullups, set/)).toBeNull();

  await fireEvent.press(workoutRow(EVENING));
  expect(workoutRow(EVENING)).toBeCollapsed();
  expect(screen.getByText('Pushups, Barbell Squat')).toBeOnTheScreen();
  expect(screen.queryByLabelText(/^Pushups, set/)).toBeNull();
});

it('names a workout started from a routine day by that day, keeping its time and routine in sight while it is open', async () => {
  const routineDay = WorkoutRoutineDay.parse({
    routineId: '01930000-0000-7000-8000-000000000001',
    dayId: '01930000-0000-7000-8000-000000000002',
    routineName: 'Upper/lower',
    dayName: 'Lower A',
  });

  const squats = {
    ...logged(new Date(2026, 10, 6, 18, 5), { Barbell_Squat: [{ weight: '100', reps: '5' }] }),
    routineDay,
  };

  const nothing = { ...logged(new Date(2026, 10, 6, 7), {}), routineDay };
  const all = [squats, nothing];

  await renderCalendar({
    past: pastOf(all),
    find: async (id) => all.find((workout) => workout.id === id) ?? null,
  });

  const card = await screen.findByRole('button', {
    name: 'Lower A, Upper/lower, 6:05 PM, 45 mins, 1 set, 1 exercise',
  });

  expect(screen.getAllByText('Lower A')).toHaveLength(2);
  expect(screen.getByText('Barbell Squat')).toBeOnTheScreen();
  expect(
    screen.getByLabelText('Lower A, Upper/lower, 7:00 AM, 45 mins, No exercises logged.'),
  ).toBeOnTheScreen();

  await fireEvent.press(card);
  expect(screen.getByText('6:05 PM, Upper/lower')).toBeOnTheScreen();
});

it('closes every workout again when another day is picked and this one comes back', async () => {
  await renderCalendar();
  await screen.findByLabelText('Workouts on Friday, 6 November');
  await fireEvent.press(workoutRow(EVENING));

  await fireEvent.press(day('2 November, 1 workout'));
  await screen.findByLabelText('Workouts on Monday, 2 November');
  expect(workoutRow('6:00 PM, 45 mins, 1 set, 1 exercise')).toBeCollapsed();

  await fireEvent.press(day('6 November, 2 workouts'));
  await screen.findByLabelText('Workouts on Friday, 6 November');
  expect(workoutRow(EVENING)).toBeCollapsed();
});

it('says when an exercise has no ticked set, and gives a workout with no exercises nothing to open', async () => {
  const unticked = logged(new Date(2026, 10, 6, 18), {
    Pushups: [{ weight: '', reps: '12', done: false }],
  });

  const empty = logged(new Date(2026, 10, 6, 7), {});
  const all = [unticked, empty];
  const onEdit = jest.fn();

  await renderCalendar({
    past: pastOf(all),
    find: async (id) => all.find((workout) => workout.id === id) ?? null,
    onEdit,
  });
  await fireEvent.press(
    await screen.findByRole('button', { name: '6:00 PM, 45 mins, 0 sets, 1 exercise' }),
  );

  expect(screen.getByLabelText('Pushups, no sets done')).toBeOnTheScreen();
  expect(screen.getByLabelText('7:00 AM, 45 mins, No exercises logged.')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /^7:00 AM/ })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Edit workout, 7:00 AM' }));
  expect(onEdit).toHaveBeenCalledWith(empty.id);
});

it("opens the editor from a pencil beside a workout's name, closed or open, without folding or unfolding it", async () => {
  const onEdit = jest.fn();

  await renderCalendar({ onEdit });
  await screen.findByLabelText('Workouts on Friday, 6 November');
  const pencil = () => screen.getByRole('button', { name: 'Edit workout, 6:05 PM' });

  expect(pencil().props['accessibilityHint']).toBe('Change its sets and exercises, or delete it.');
  await fireEvent.press(pencil());
  expect(onEdit).toHaveBeenLastCalledWith(fridayEvening.id);
  expect(workoutRow(EVENING)).toBeCollapsed();

  await fireEvent.press(workoutRow(EVENING));
  expect(onEdit).toHaveBeenCalledTimes(1);
  await fireEvent.press(pencil());
  expect(onEdit).toHaveBeenCalledTimes(2);
  expect(workoutRow(EVENING)).toBeExpanded();
  // A pressable inside another one can't be reached with a screen reader.
  expect(within(workoutRow(EVENING)).queryByRole('button', { name: /^Edit workout/ })).toBeNull();
});

it('hangs on nine rings that stay still while a sheet turns, with more sheets showing below', async () => {
  await renderCalendar();
  const rings = screen.getAllByTestId('binding-ring', hidden);

  expect(rings).toHaveLength(9);
  expect(screen.getAllByTestId('stacked-sheet', hidden)).toHaveLength(2);
  expect(screen.queryAllByTestId('binding-ring')).toEqual([]);
  expect(within(screen.getByTestId('month-flip')).queryAllByTestId('binding-ring', hidden)).toEqual(
    [],
  );
});

describe('the days of the calendar', () => {
  const circle = (key: string) => screen.getByTestId(`circle-${key}`);
  const { accent, onAccent, label } = colors.light;

  it('gives all six weeks their own height, filling the sheet, when every day can be tapped', async () => {
    await renderCalendar({ now: new Date(2026, 10, 30, 9) });

    const weeks = screen.getAllByTestId(/^week-/);
    const sheet = weeks[0]?.parent;
    const { paddingTop, paddingBottom } = StyleSheet.flatten(sheet?.props['style']);

    const heights = weeks.map((week) => StyleSheet.flatten(week.props['style']).height);

    const parts = (sheet?.queryAll((part) => part.parent === sheet) ?? []).map(
      (part) => StyleSheet.flatten(part.props['style']).height,
    );

    expect(heights).toHaveLength(6);
    expect(new Set(heights).size).toBe(1);
    expect(parts.reduce((sum, part) => sum + part, paddingTop + paddingBottom)).toBe(height() - 2);
  });

  it('fills the grid out with the days either side, quiet, silent and not tappable', async () => {
    await renderCalendar();
    const november = within(screen.getByTestId(`month-sheet-${NOVEMBER}`));
    const outside = november.getAllByTestId('outside-day', hidden);

    // November 2026 starts on a Sunday and ends on a Monday.
    expect(outside.map((place) => within(place).getByText(/^\d+$/, hidden).children[0])).toEqual([
      '26',
      '27',
      '28',
      '29',
      '30',
      '31',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);

    for (const place of outside) {
      expect(within(place).getByText(/^\d+$/, hidden)).toHaveStyle({
        color: colors.light.outsideDay,
      });
    }

    expect(november.queryAllByTestId('outside-day')).toEqual([]);
    expect(november.getAllByText('26')).toHaveLength(1);

    // Friday 30 October has a workout: no dot for it here, and nothing to press.
    expect(november.queryByTestId('dot-2026-10-30', hidden)).toBeNull();
    expect(november.queryByLabelText(/October/, hidden)).toBeNull();
    expect(outside.every((place) => place.props['pointerEvents'] === 'none')).toBe(true);
  });

  it('rings today, and fills the day picked', async () => {
    await renderCalendar();

    expect(circle('2026-11-07')).toHaveStyle({ borderWidth: 1.5, borderColor: accent });
    expect(circle('2026-11-07')).not.toHaveStyle({ backgroundColor: accent });
    expect(screen.getByText('7')).toHaveStyle({ color: accent, fontWeight: '700' });

    expect(circle('2026-11-06')).toHaveStyle({ backgroundColor: accent });
    expect(screen.getByText('6')).toHaveStyle({ color: onAccent, fontWeight: '700' });
    expect(screen.getByText('5')).toHaveStyle({ color: label, fontWeight: '400' });
  });

  it('only fills today once it is picked, without the ring as well', async () => {
    await renderCalendar();
    await fireEvent.press(day('7 November, today, no workout'));

    expect(circle('2026-11-07')).toHaveStyle({ backgroundColor: accent });
    expect(circle('2026-11-07')).not.toHaveStyle({ borderWidth: 1.5 });
    expect(screen.getByText('7')).toHaveStyle({ color: onAccent });
  });

  it('shrinks a day under the finger, or dims it under Reduce Motion', async () => {
    const pressed = () => screen.getByTestId('circle-2026-11-02').parent;

    const touch = {
      persist: () => {},
      currentTarget: { measure: () => {} },
      nativeEvent: { pageX: 0, pageY: 0 },
    };

    await renderCalendar();
    await fireEvent(day('2 November, 1 workout'), 'responderGrant', touch);
    expect(pressed()).toHaveStyle({ transform: [{ scale: 0.93 }] });
    await screen.unmount();

    const enabled = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);

    try {
      await renderCalendar();
      await fireEvent(day('2 November, 1 workout'), 'responderGrant', touch);
      expect(pressed()).toHaveStyle({ opacity: 0.6 });
      expect(pressed()).not.toHaveStyle({ transform: [{ scale: 0.93 }] });
    } finally {
      enabled.mockResolvedValue(false);
    }
  });
});

it("names the person's own exercises in a day, and one this phone doesn't have without its id", async () => {
  const workout = logged(new Date(2026, 10, 6, 18), {
    [ownExercise.id]: [{ weight: '20', reps: '10' }],
    '01930000-0000-7000-8000-0000000000ff': [{ weight: '30', reps: '5' }],
  });

  await render(
    <WithOwnExercise>
      <GestureHandlerRootView>
        <PastWorkouts
          past={pastOf([workout])}
          now={now}
          unit="kg"
          initialDay={null}
          find={async () => workout}
          onRetry={() => {}}
          onEdit={() => {}}
        />
      </GestureHandlerRootView>
    </WithOwnExercise>,
  );

  expect(await screen.findByText('Landmine twist, Exercise unavailable')).toBeOnTheScreen();
  await fireEvent.press(workoutRow('6:00 PM, 45 mins, 2 sets, 2 exercises'));
  expect(screen.getByLabelText('Landmine twist, set 1, 20 kg for 10 reps')).toBeOnTheScreen();
  expect(screen.getByLabelText('Exercise unavailable, set 1, 30 kg for 5 reps')).toBeOnTheScreen();
});

it('lists the workouts of the day tapped, and says so when it has none', async () => {
  await renderCalendar();
  await fireEvent.press(day('2 November, 1 workout'));

  expect(await screen.findByLabelText('Workouts on Monday, 2 November')).toBeOnTheScreen();
  expect(screen.getByText('Barbell Deadlift')).toBeOnTheScreen();
  expect(screen.queryByLabelText('Workouts on Friday, 6 November')).toBeNull();

  await fireEvent.press(day('3 November, no workout'));
  expect(screen.getByText('No workout on Tuesday, 3 November.')).toBeOnTheScreen();
  expect(screen.queryByLabelText(/^Workouts on/)).toBeNull();
});

it('has nothing to tap on days still to come', async () => {
  await renderCalendar();

  expect(screen.getByLabelText('8 November, still to come')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /^8 November/ })).toBeNull();
});

it('asks for a day after stepping to an earlier month', async () => {
  await renderCalendar();
  await fireEvent.press(day('2 November, 1 workout'));
  await screen.findByLabelText('Workouts on Monday, 2 November');
  await fireEvent.press(previous());

  expect(await screen.findByText('Tap a day to see its workouts.')).toBeOnTheScreen();
  expect(screen.queryByLabelText(/^Workouts on/)).toBeNull();
});

it('opens on the day it was given, in that month', async () => {
  await renderCalendar({ initialDay: DayKey.parse('2026-10-30') });

  expect(screen.getByRole('header', { name: 'October 2026' })).toBeOnTheScreen();
  expect(await screen.findByLabelText('Workouts on Friday, 30 October')).toBeOnTheScreen();
});

it('opens on this month when the day it was given is still to come', async () => {
  await renderCalendar({ initialDay: DayKey.parse('2026-12-25') });

  expect(screen.getByRole('header', { name: 'November 2026' })).toBeOnTheScreen();
  expect(day('6 November, 2 workouts')).toBeSelected();
});

it("offers a retry when a day's workouts can't be read, and shows them once they can", async () => {
  const failOnce = jest.fn(find).mockRejectedValueOnce(new Error('database is locked'));

  await renderCalendar({ find: failOnce, initialDay: DayKey.parse('2026-10-30') });
  await fireEvent.press(
    await screen.findByRole('button', { name: "Could not open this day's workouts. Retry" }),
  );

  expect(await screen.findByLabelText('Workouts on Friday, 30 October')).toBeOnTheScreen();
});

describe("the month's workout count", () => {
  const window = Dimensions.get('window');
  const pill = () => screen.getByTestId('month-count');
  const besideTheMonth = () => screen.getByRole('header', { name: 'November 2026' }).parent;

  afterEach(() => act(() => Dimensions.set({ window })));

  it('sits in a pill beside the month, and on its own row under it at the larger text sizes', async () => {
    Dimensions.set({ window: { ...window, fontScale: 1 } });
    await renderCalendar();

    expect(pill()).toHaveTextContent('3 workouts');
    expect(pill()).toHaveStyle({ backgroundColor: colors.light.accentSoft });
    expect(pill().parent).toBe(besideTheMonth());
    const oneRow = height();

    await act(() => Dimensions.set({ window: { ...window, fontScale: 1.3 } }));
    expect(pill()).toHaveTextContent('3 workouts');
    expect(pill().parent).not.toBe(besideTheMonth());
    expect(height()).toBeGreaterThan(oneRow);
  });

  it('says 0 workouts in a month without any', async () => {
    await renderCalendar({ past: pastOf(saved.slice(-1)) });

    expect(pill()).toHaveTextContent('0 workouts');
  });

  it('shows no pill while the workouts are still being read', async () => {
    await renderCalendar({ past: { kind: 'loading' } });

    expect(screen.queryByTestId('month-count')).toBeNull();
  });
});

it('offers a retry instead of a count or empty days when the workouts could not be read', async () => {
  const retry = jest.fn();

  await renderCalendar({ past: { kind: 'failed' }, onRetry: retry });

  expect(screen.queryByTestId('month-count')).toBeNull();
  expect(screen.queryByLabelText(/no workout/)).toBeNull();
  await fireEvent.press(
    screen.getByRole('button', { name: 'Could not open past workouts. Retry' }),
  );
  expect(retry).toHaveBeenCalledTimes(1);
});
