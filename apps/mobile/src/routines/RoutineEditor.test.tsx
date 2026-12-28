import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { AccessibilityInfo, BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { sortableCallbacks } from '../components/sortablesMock.tsx';
import { bundledCatalogue } from '../exercises/catalogue.ts';
import { ownExercise, WithOwnExercise } from '../exercises/OwnExerciseTestProvider.tsx';
import { DAY_GLIDE_SPRING } from '../motion/curves.ts';
import { currentStyle } from '../testing/animatedStyle.ts';
import { applyRoutineEdit, Routine, RoutineDayId, type RoutineExerciseId } from './routine.ts';
import { DAY_TAB_PILL_TEST_ID, resolveTabRect, type TabRect } from './DayTabs.tsx';
import {
  DAY_TRACK_TEST_ID,
  mountedDayIndices,
  RoutineEditor,
  stepSlideDirection,
  type EditorStep,
} from './RoutineEditor.tsx';

jest.setTimeout(15_000);

beforeEach(() => {
  jest.spyOn(View.prototype, 'measureInWindow').mockImplementation((...args) => {
    const [callback] = args;

    if (callback instanceof Function) {
      callback(20, 200, 350, 56);
    }
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const touch = (absoluteY: number, absoluteX = 0) => ({
  id: 0,
  x: absoluteX,
  y: absoluteY,
  absoluteX,
  absoluteY,
});

/** A hold on the item at `fromIndex`, slid `distance` points, let go at `toIndex`. */
async function drag(
  which: 'grid' | 'flex',
  key: string,
  fromIndex: number,
  toIndex: number,
  distance: number,
) {
  await act(async () => {
    sortableCallbacks(which).onDragStart({ key, fromIndex });

    if (distance > 0) {
      sortableCallbacks(which).onDragMove({ key, fromIndex, touchData: touch(0) });
      sortableCallbacks(which).onDragMove({ key, fromIndex, touchData: touch(distance) });
    }

    sortableCallbacks(which).onDragEnd({ key, fromIndex, toIndex });
  });
}

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const pushPull = Routine.parse({
  id: '01930000-0000-7000-8000-000000000001',
  name: 'Push pull',
  days: [
    {
      id: '01930000-0000-7000-8000-000000000002',
      name: 'Push',
      exercises: [
        {
          id: '01930000-0000-7000-8000-000000000003',
          exerciseId: 'Barbell_Squat',
          sets: 3,
          reps: 8,
        },
        { id: '01930000-0000-7000-8000-000000000004', exerciseId: 'Pushups', sets: 2, reps: 20 },
        { id: '01930000-0000-7000-8000-000000000005', exerciseId: 'Pullups', sets: 4, reps: 6 },
      ],
    },
    { id: '01930000-0000-7000-8000-000000000006', name: 'Pull', exercises: [] },
    { id: '01930000-0000-7000-8000-000000000007', name: 'Legs', exercises: [] },
  ],
});

type Seen = {
  routine: Routine;
  swaps: [RoutineDayId, RoutineExerciseId][];
  saves: number;
  closes: number;
};

function renderEditor(
  start: Routine,
  firstStep: EditorStep,
  options: { mode?: 'new' | 'edit'; saving?: boolean } = {},
) {
  const seen: Seen = { routine: start, swaps: [], saves: 0, closes: 0 };

  function Harness() {
    const [routine, setRoutine] = useState(start);
    const [step, setStep] = useState(firstStep);
    const [dayId, setDayId] = useState<RoutineDayId | null>(null);
    const [addedCount, setAddedCount] = useState(0);
    const day = routine.days.find((candidate) => candidate.id === dayId) ?? routine.days[0];

    seen.routine = routine;

    if (day === undefined) {
      return null;
    }

    function addDay() {
      const nextNum = addedCount + 1;

      const added = RoutineDayId.parse(
        `01930000-0000-7000-8000-${String(900 + nextNum).padStart(12, '0')}`,
      );

      setAddedCount(nextNum);
      setRoutine((current) => applyRoutineEdit(current, { kind: 'add-day', dayId: added }));
      setDayId(added);
    }

    return (
      <RoutineEditor
        mode={options.mode ?? 'new'}
        routine={routine}
        step={step}
        day={day}
        saving={options.saving ?? false}
        failed={false}
        onStep={setStep}
        onDay={setDayId}
        onEdit={(edit) => setRoutine((current) => applyRoutineEdit(current, edit))}
        onAddDay={addDay}
        onAddExercise={() => {}}
        onSwapExercise={(swapDay, rowId) => seen.swaps.push([swapDay, rowId])}
        onClose={() => {
          seen.closes += 1;
        }}
        onSave={() => {
          seen.saves += 1;
        }}
      />
    );
  }

  return {
    seen,
    rendered: render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <GestureHandlerRootView>
          <Harness />
        </GestureHandlerRootView>
      </SafeAreaProvider>,
    ),
  };
}

it("says a bundled exercise opens instructions, and a person's own opens its details, and how to move either", async () => {
  const mixed = Routine.parse({
    ...pushPull,
    days: [
      {
        ...pushPull.days[0],
        exercises: [
          pushPull.days[0]?.exercises[0],
          {
            id: '01930000-0000-7000-8000-000000000098',
            exerciseId: ownExercise.id,
            sets: 3,
            reps: 10,
          },
        ],
      },
    ],
  });

  const [day] = mixed.days;

  if (day === undefined) throw new Error('expected fixture day');

  await render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <GestureHandlerRootView>
        <WithOwnExercise>
          <RoutineEditor
            mode="edit"
            routine={mixed}
            step="days"
            day={day}
            saving={false}
            failed={false}
            onStep={() => {}}
            onDay={() => {}}
            onEdit={() => {}}
            onAddDay={() => {}}
            onAddExercise={() => {}}
            onSwapExercise={() => {}}
            onClose={() => {}}
            onSave={() => {}}
          />
        </WithOwnExercise>
      </GestureHandlerRootView>
    </SafeAreaProvider>,
  );

  const own = await screen.findByRole('button', { name: 'Landmine twist, 3 sets of 10 reps' });

  expect(own.props.accessibilityHint).toBe(
    'Opens exercise details. Press and hold to move, swap or remove it.',
  );
  expect(
    screen.getByRole('button', { name: 'Barbell Squat, 3 sets of 8 reps' }).props.accessibilityHint,
  ).toBe('Opens exercise instructions. Press and hold to move, swap or remove it.');
});

const empty = Routine.parse({
  ...pushPull,
  name: '',
  days: [{ ...pushPull.days[1], name: 'Day 1' }],
});

const order = (routine: Routine) =>
  routine.days[0]?.exercises.map((exercise) => exercise.exerciseId);

const card = (label: string) => screen.getByLabelText(label);
const squatRow = pushPull.days[0]?.exercises[0]?.id ?? '';
const pushupsRow = pushPull.days[0]?.exercises[1]?.id ?? '';

describe('the name step', () => {
  it('keeps Next disabled until the name has more than spaces', async () => {
    const { rendered } = renderEditor(empty, 'name');

    await rendered;
    expect(screen.getByRole('header', { name: 'What do you want to call it?' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Routine name'), '   ');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Routine name'), 'Legs');
    expect(screen.getByRole('button', { name: 'Next' })).not.toBeDisabled();
  });

  it('keeps the draft when going on to the days and back', async () => {
    const { seen, rendered } = renderEditor({ ...pushPull, name: '' }, 'name');

    await rendered;
    await fireEvent.changeText(screen.getByLabelText('Routine name'), 'Push pull legs');
    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByLabelText('Day 1 name').props.value).toBe('Push');
    await fireEvent.changeText(screen.getByLabelText('Day 1 name'), 'Chest');
    await fireEvent.press(screen.getByRole('button', { name: 'Back to the name' }));
    expect(screen.getByLabelText('Routine name').props.value).toBe('Push pull legs');
    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByLabelText('Day 1 name').props.value).toBe('Chest');
    expect(seen.routine.days[0]?.exercises).toHaveLength(3);
  });

  it('closes from ✕', async () => {
    const { seen, rendered } = renderEditor(empty, 'name');

    await rendered;
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(seen.closes).toBe(1);
  });
});

describe('the days step', () => {
  it('walks the days with Next: <day> and saves from the last day and from ✓', async () => {
    const { seen, rendered } = renderEditor(pushPull, 'days');

    await rendered;
    expect(screen.getByText('Day 1 of 3')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Next: Pull' }));
    expect(screen.getByText('Day 2 of 3')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Pull' })).toBeSelected();
    await fireEvent.press(screen.getByRole('button', { name: 'Next: Legs' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save routine' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(seen.saves).toBe(2);
    await fireEvent.press(screen.getByRole('tab', { name: 'Push' }));
    expect(screen.getByText('Day 1 of 3')).toBeOnTheScreen();
  });

  it('keeps the day name field at least 44 points tall and lets the Sets and Reps labels grow with large text', async () => {
    const { rendered } = renderEditor(pushPull, 'days');

    await rendered;

    const nameField = StyleSheet.flatten(screen.getByLabelText('Day 1 name').props.style);

    expect(nameField.minHeight).toBeGreaterThanOrEqual(44);

    for (const label of ['Sets', 'Reps']) {
      const style = StyleSheet.flatten(screen.getAllByText(label)[0]?.props.style);

      expect(style.width).toBeUndefined();
      expect(style.minWidth).toBeGreaterThan(0);
    }
  });

  it('slides an exercise to a new place in one move, with a selection tap on the lift and a light one on the drop', async () => {
    const selection = jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined);
    const impact = jest.spyOn(Haptics, 'impactAsync').mockResolvedValue(undefined);
    const { seen, rendered } = renderEditor(pushPull, 'days');

    await rendered;
    await drag('grid', squatRow, 0, 2, 140);
    expect(order(seen.routine)).toEqual(['Pushups', 'Pullups', 'Barbell_Squat']);
    expect(selection).toHaveBeenCalledTimes(1);
    expect(impact).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
    expect(screen.queryAllByRole('menuitem')).toEqual([]);
  });

  it('opens a menu of Swap exercise and Remove, and no moves, when a card is lifted without sliding past a small wobble', async () => {
    jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined);
    const { seen, rendered } = renderEditor(pushPull, 'days');

    await rendered;
    await drag('grid', pushupsRow, 1, 1, 5);
    expect(screen.getAllByRole('menuitem').map((item) => item.props.accessibilityLabel)).toEqual([
      'Swap exercise',
      'Remove',
    ]);
    await fireEvent.press(screen.getByRole('menuitem', { name: 'Swap exercise' }));
    expect(seen.swaps).toEqual([[pushPull.days[0]?.id, pushupsRow]]);
    expect(screen.queryAllByRole('menuitem')).toEqual([]);

    await drag('grid', pushupsRow, 1, 1, 0);
    await fireEvent.press(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(order(seen.routine)).toEqual(['Barbell_Squat', 'Pullups']);

    await drag('grid', squatRow, 0, 0, 0);
    await fireEvent.press(screen.getByRole('button', { name: 'Close menu' }));
    expect(screen.queryAllByRole('menuitem')).toEqual([]);
    expect(order(seen.routine)).toEqual(['Barbell_Squat', 'Pullups']);
  });

  it('does nothing when a card is slid and brought back to where it started', async () => {
    jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined);
    const impact = jest.spyOn(Haptics, 'impactAsync').mockResolvedValue(undefined);
    const { seen, rendered } = renderEditor(pushPull, 'days');

    await rendered;
    await drag('grid', squatRow, 0, 0, 60);
    expect(order(seen.routine)).toEqual(['Barbell_Squat', 'Pushups', 'Pullups']);
    expect(screen.queryAllByRole('menuitem')).toEqual([]);
    expect(impact).not.toHaveBeenCalled();
  });

  it('offers the same exercise actions to VoiceOver', async () => {
    const { seen, rendered } = renderEditor(pushPull, 'days');

    await rendered;

    const squat = card('Barbell Squat, 3 sets of 8 reps');

    expect(squat.props.accessibilityActions.map((action: { name: string }) => action.name)).toEqual(
      ['move-down', 'swap', 'remove'],
    );
    await fireEvent(squat, 'accessibilityAction', { nativeEvent: { actionName: 'move-down' } });
    expect(order(seen.routine)).toEqual(['Pushups', 'Barbell_Squat', 'Pullups']);
    await fireEvent(card('Barbell Squat, 3 sets of 8 reps'), 'accessibilityAction', {
      nativeEvent: { actionName: 'move-up' },
    });
    expect(order(seen.routine)).toEqual(['Barbell_Squat', 'Pushups', 'Pullups']);
    await fireEvent(card('Pushups, 2 sets of 20 reps'), 'accessibilityAction', {
      nativeEvent: { actionName: 'swap' },
    });
    expect(seen.swaps).toHaveLength(1);
    await fireEvent(card('Pushups, 2 sets of 20 reps'), 'accessibilityAction', {
      nativeEvent: { actionName: 'remove' },
    });
    expect(order(seen.routine)).toEqual(['Barbell_Squat', 'Pullups']);
  });

  it('slides a day tab to a new place, and a lifted tab offers only Remove day while there is more than one day', async () => {
    jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined);
    jest.spyOn(Haptics, 'impactAsync').mockResolvedValue(undefined);
    const { seen, rendered } = renderEditor(pushPull, 'days');
    const names = () => seen.routine.days.map((day) => day.name);

    await rendered;
    await drag('flex', pushPull.days[0]?.id ?? '', 0, 2, 120);
    expect(names()).toEqual(['Pull', 'Legs', 'Push']);

    await drag('flex', pushPull.days[2]?.id ?? '', 1, 1, 0);
    expect(screen.getAllByRole('menuitem').map((item) => item.props.accessibilityLabel)).toEqual([
      'Remove day',
    ]);
    await fireEvent.press(screen.getByRole('menuitem', { name: 'Remove day' }));
    await drag('flex', pushPull.days[1]?.id ?? '', 0, 0, 0);
    await fireEvent.press(screen.getByRole('menuitem', { name: 'Remove day' }));
    expect(names()).toEqual(['Push']);

    await drag('flex', pushPull.days[0]?.id ?? '', 0, 0, 0);
    expect(screen.queryAllByRole('menuitem')).toEqual([]);
  });

  it('keeps Move left and Move right for VoiceOver, never removing the last day', async () => {
    const { seen, rendered } = renderEditor(pushPull, 'days');
    const names = () => seen.routine.days.map((day) => day.name);

    const actionsOf = (name: string) =>
      screen
        .getByRole('tab', { name })
        .props.accessibilityActions.map((action: { name: string }) => action.name);

    await rendered;
    expect(actionsOf('Push')).toEqual(['move-right', 'remove']);
    await fireEvent(screen.getByRole('tab', { name: 'Push' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'move-right' },
    });
    expect(names()).toEqual(['Pull', 'Push', 'Legs']);
    expect(actionsOf('Legs')).toEqual(['move-left', 'remove']);
    await fireEvent(screen.getByRole('tab', { name: 'Legs' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'move-left' },
    });
    expect(names()).toEqual(['Pull', 'Legs', 'Push']);
    await fireEvent(screen.getByRole('tab', { name: 'Legs' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'remove' },
    });
    await fireEvent(screen.getByRole('tab', { name: 'Pull' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'remove' },
    });
    expect(names()).toEqual(['Push']);
    expect(actionsOf('Push')).toEqual([]);
    await act(async () => {});
    expect(screen.getByText('Day 1 of 1')).toBeOnTheScreen();
  });

  it('disables day-tab sorting with one day, fires selection haptics on day switch and slot swap, and marks bottom Save routine busy while saving', async () => {
    const selection = jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined);
    const single = Routine.parse({ ...pushPull, days: [{ ...pushPull.days[1], name: 'Push' }] });
    const first = renderEditor(single, 'days', { saving: true });
    const firstView = await first.rendered;

    expect(sortableCallbacks('flex').sortEnabled).toBe(false);
    expect(screen.getByRole('button', { name: 'Save routine' })).toBeBusy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeBusy();
    await firstView.unmount();

    const multi = renderEditor(pushPull, 'days');

    await multi.rendered;
    expect(sortableCallbacks('flex').sortEnabled).toBe(true);

    await fireEvent.press(screen.getByRole('tab', { name: 'Push' }));
    expect(selection).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('tab', { name: 'Pull' }));
    expect(selection).toHaveBeenCalledTimes(1);

    await act(async () => {
      sortableCallbacks('grid').onOrderChange?.({ key: squatRow, fromIndex: 0, toIndex: 1 });
    });
    expect(selection).toHaveBeenCalledTimes(2);
  });

  it('inverts step slide direction in edit mode and uses a check glyph on the Rename Done button', async () => {
    expect(stepSlideDirection('new', 'name')).toBe('left');
    expect(stepSlideDirection('new', 'days')).toBe('right');
    expect(stepSlideDirection('edit', 'days')).toBe('left');
    expect(stepSlideDirection('edit', 'name')).toBe('right');

    const { rendered } = renderEditor(pushPull, 'name', { mode: 'edit' });

    await rendered;
    const done = screen.getByRole('button', { name: 'Done' });

    expect(within(done).getByTestId('glyph-check')).toBeOnTheScreen();
    expect(within(done).queryByTestId('glyph-arrow')).toBeNull();
  });

  it('opens exercise details in-sheet on short tap, closes via Back or hardware back, skips unknown exercises, and ignores taps right after a hold or drag', async () => {
    jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined);
    jest.spyOn(Haptics, 'impactAsync').mockResolvedValue(undefined);
    let hardwareBack: Parameters<typeof BackHandler.addEventListener>[1] | null = null;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      hardwareBack = handler;

      return {
        remove: () => {
          hardwareBack = null;
        },
      };
    });

    const withUnknown = Routine.parse({
      ...pushPull,
      days: [
        {
          ...pushPull.days[0],
          exercises: [
            ...(pushPull.days[0]?.exercises.slice(0, 2) ?? []),
            {
              id: '01930000-0000-7000-8000-000000000099',
              exerciseId: 'Removed_Exercise',
              sets: 3,
              reps: 10,
            },
          ],
        },
      ],
    });

    const { rendered } = renderEditor(withUnknown, 'days');

    await rendered;
    const squat = screen.getByRole('button', { name: 'Barbell Squat, 3 sets of 8 reps' });

    await fireEvent(squat, 'pressIn');
    await fireEvent.press(squat);
    expect(screen.getByRole('header', { name: 'Barbell Squat' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'How to do it' })).toBeOnTheScreen();

    // Back button closes the in-sheet detail and returns to the days step.
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('header', { name: 'How to do it' })).toBeNull();

    expect(
      screen.queryByRole('button', { name: 'Exercise unavailable, 3 sets of 10 reps' }),
    ).toBeNull();
    expect(screen.getByLabelText('Exercise unavailable, 3 sets of 10 reps')).toBeOnTheScreen();

    // Drag ends and immediately delivers a stray press: must not open instructions.
    await drag('grid', squatRow, 0, 1, 120);
    await fireEvent.press(screen.getByRole('button', { name: 'Barbell Squat, 3 sets of 8 reps' }));
    expect(screen.queryByRole('header', { name: 'How to do it' })).toBeNull();

    // Hold without drag opens the menu and also suppresses a stray press.
    await drag('grid', pushupsRow, 0, 0, 0);
    await fireEvent.press(screen.getByRole('button', { name: 'Pushups, 2 sets of 20 reps' }));
    expect(screen.queryByRole('header', { name: 'How to do it' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Close menu' }));
    await waitFor(() => expect(screen.queryByTestId('hold-menu')).toBeNull());

    // A fresh tap opens Pushups details and Android hardware back closes it.
    const pushups = screen.getByRole('button', { name: 'Pushups, 2 sets of 20 reps' });

    await fireEvent(pushups, 'pressIn');
    await fireEvent.press(pushups);
    expect(screen.getByRole('header', { name: 'Pushups' })).toBeOnTheScreen();
    expect(hardwareBack).not.toBeNull();

    let handled: boolean | null | undefined;

    await act(async () => {
      handled = hardwareBack?.({ type: 'hardwareBackPress', timeStamp: 0 });
    });
    expect(handled).toBe(true);
    expect(screen.queryByRole('header', { name: 'How to do it' })).toBeNull();
  });

  it('glides the side-by-side day track and top pill with a critically damped spring, settles height on completion, and snaps on reorder/Reduce Motion', async () => {
    const pushDay = pushPull.days[0];
    const pullDay = pushPull.days[1];
    const legsDay = pushPull.days[2];

    if (pushDay === undefined || pullDay === undefined || legsDay === undefined) {
      throw new Error('expected 3 days in pushPull fixture');
    }

    expect(DAY_GLIDE_SPRING).toEqual({ damping: 33, stiffness: 320, mass: 0.85 });

    // Pure geometry: Sortable.Flex zero-origin summing + multi-row wrap preservation.
    const rowMeasured = new Map<RoutineDayId, TabRect>([
      [pushDay.id, { x: 0, y: 0, width: 70, height: 44 }],
      [pullDay.id, { x: 0, y: 0, width: 64, height: 44 }],
      [legsDay.id, { x: 0, y: 0, width: 68, height: 44 }],
    ]);

    expect(resolveTabRect(pushPull.days, pullDay.id, rowMeasured)).toEqual({
      x: 76,
      y: 0,
      width: 64,
      height: 44,
    });
    expect(resolveTabRect([pullDay, pushDay, legsDay], pushDay.id, rowMeasured)).toEqual({
      x: 70,
      y: 0,
      width: 70,
      height: 44,
    });

    const wrappedMeasured = new Map<RoutineDayId, TabRect>([
      [pushDay.id, { x: 0, y: 0, width: 70, height: 44 }],
      [pullDay.id, { x: 76, y: 0, width: 64, height: 44 }],
      [legsDay.id, { x: 0, y: 50, width: 68, height: 44 }],
    ]);

    expect(resolveTabRect(pushPull.days, legsDay.id, wrappedMeasured)).toEqual({
      x: 0,
      y: 50,
      width: 68,
      height: 44,
    });

    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined);
    jest.spyOn(Haptics, 'impactAsync').mockResolvedValue(undefined);
    const scrollToSpy = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});

    const pillBox = () => {
      const style = currentStyle(screen.getByTestId(DAY_TAB_PILL_TEST_ID));

      return { x: style.transform[0].translateX, width: style.width, opacity: style.opacity };
    };

    const trackState = () => {
      const style = currentStyle(screen.getByTestId(DAY_TRACK_TEST_ID));

      return { x: style.transform[0].translateX, opacity: style.opacity };
    };

    const viewportHeight = () => {
      const viewport = screen.getByTestId(DAY_TRACK_TEST_ID).parent;

      return viewport === null ? undefined : StyleSheet.flatten(viewport.props.style)?.height;
    };

    const PAGE_WIDTH = 390;
    const SPRING_SETTLE_MS = 800;

    async function measureTrackAndTabs() {
      const track = screen.getByTestId(DAY_TRACK_TEST_ID);
      const viewport = track.parent;

      if (viewport !== null) {
        await fireEvent(viewport, 'layout', {
          nativeEvent: { layout: { x: 0, y: 0, width: PAGE_WIDTH, height: 620 } },
        });
      }

      const [pushPanel, pullPanel, legsPanel] = track.children;

      for (const [panel, height] of [
        [pushPanel, 620],
        [pullPanel, 220],
        [legsPanel, 240],
      ] as const) {
        if (panel instanceof Object) {
          await fireEvent(panel, 'layout', {
            nativeEvent: { layout: { x: 0, y: 0, width: PAGE_WIDTH, height } },
          });
        }
      }

      for (const [name, width] of [
        ['Push', 70],
        ['Pull', 64],
        ['Legs', 68],
      ] as const) {
        const wrapper = screen.getByRole('tab', { name }).parent;

        if (wrapper !== null) {
          await fireEvent(wrapper, 'layout', {
            nativeEvent: { layout: { x: 0, y: 0, width, height: 44 } },
          });
        }
      }

      await act(() => jest.advanceTimersByTime(16));
    }

    const first = renderEditor(pushPull, 'days');
    const firstView = await first.rendered;

    await measureTrackAndTabs();
    expect(trackState()).toEqual({ x: 0, opacity: 1 });
    expect(pillBox()).toEqual({ x: 0, width: 70, opacity: 1 });
    expect(viewportHeight()).toBe(620);

    // Forward switch Push (tall 620) -> Pull (short 220): both track and pill glide with DAY_GLIDE_SPRING,
    // holding tall viewportHeight during the spring and settling to 220 only once the spring completes.
    await fireEvent.press(screen.getByRole('tab', { name: 'Pull' }));
    expect(screen.getByText('Day 2 of 3')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Barbell Squat, 3 sets of 8 reps' })).toBeNull();
    expect(scrollToSpy).toHaveBeenCalledWith({ x: 52, animated: true });

    await act(() => jest.advanceTimersByTime(80));
    expect(pillBox().x).toBeGreaterThan(0);
    expect(pillBox().x).toBeLessThan(76);
    expect(trackState().x).toBeLessThan(0);
    expect(trackState().x).toBeGreaterThan(-PAGE_WIDTH);
    expect(trackState().opacity).toBe(1);
    expect(viewportHeight()).toBe(620);

    // Past 170ms the critically damped spring is still gliding smoothly on its tail without overshooting.
    await act(() => jest.advanceTimersByTime(100));
    expect(trackState().x).toBeGreaterThan(-PAGE_WIDTH);
    expect(trackState().x).toBeLessThan(-PAGE_WIDTH * 0.7);
    expect(pillBox().x).toBeLessThan(76);
    expect(pillBox().x).toBeGreaterThan(50);
    expect(viewportHeight()).toBe(620);

    await act(() => jest.advanceTimersByTime(SPRING_SETTLE_MS));
    expect(pillBox()).toEqual({ x: 76, width: 64, opacity: 1 });
    expect(trackState()).toEqual({ x: -PAGE_WIDTH, opacity: 1 });
    expect(viewportHeight()).toBe(220);

    // Reverse switch Pull (1) -> Push (0): track springs back -390 -> 0 and height expands to 620 right away.
    await fireEvent.press(screen.getByRole('tab', { name: 'Push' }));
    expect(viewportHeight()).toBe(620);
    await act(() => jest.advanceTimersByTime(80));
    expect(trackState().x).toBeGreaterThan(-PAGE_WIDTH);
    expect(trackState().x).toBeLessThan(0);

    await act(() => jest.advanceTimersByTime(SPRING_SETTLE_MS));
    expect(trackState()).toEqual({ x: 0, opacity: 1 });
    expect(
      screen.getByRole('button', { name: 'Barbell Squat, 3 sets of 8 reps' }),
    ).toBeOnTheScreen();
    await drag('grid', squatRow, 0, 1, 120);
    expect(order(first.seen.routine)).toEqual(['Pushups', 'Barbell_Squat', 'Pullups']);

    // Tapping + appends Day 4 (index 3): track springs 0 -> -1170, pill springs to x=220, strip auto-scrolls to 196.
    scrollToSpy.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Add a day' }));
    const day4Wrapper = screen.getByRole('tab', { name: 'Day 4' }).parent;

    if (day4Wrapper !== null) {
      await fireEvent(day4Wrapper, 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 72, height: 44 } },
      });
    }

    expect(scrollToSpy).toHaveBeenCalledWith({ x: 196, animated: true });
    await act(() => jest.advanceTimersByTime(80));
    expect(pillBox().x).toBeGreaterThan(0);
    expect(pillBox().x).toBeLessThan(220);
    expect(trackState().x).toBeLessThan(0);
    expect(trackState().x).toBeGreaterThan(-PAGE_WIDTH * 3);

    await act(() => jest.advanceTimersByTime(SPRING_SETTLE_MS));
    expect(pillBox()).toEqual({ x: 220, width: 72, opacity: 1 });
    expect(trackState()).toEqual({ x: -PAGE_WIDTH * 3, opacity: 1 });

    // Reordering active Day 4 from index 3 -> 0 snaps both track and pill immediately to x = 0.
    const day4Id = first.seen.routine.days[3]?.id ?? '';

    await drag('flex', day4Id, 3, 0, 120);
    await act(() => jest.advanceTimersByTime(16));
    expect(pillBox()).toEqual({ x: 0, width: 72, opacity: 1 });
    expect(trackState()).toEqual({ x: 0, opacity: 1 });
    await firstView.unmount();

    // Under Reduce Motion: track and pill snap immediately with a crisp opacity fade (no horizontal spring).
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    scrollToSpy.mockClear();
    const reduced = renderEditor(pushPull, 'days');

    await reduced.rendered;
    await act(async () => undefined);
    await measureTrackAndTabs();

    await fireEvent.press(screen.getByRole('tab', { name: 'Pull' }));
    expect(scrollToSpy).toHaveBeenCalledWith({ x: 52, animated: false });
    expect(viewportHeight()).toBe(220);
    await act(() => jest.advanceTimersByTime(16));
    expect(pillBox()).toEqual({ x: 76, width: 64, opacity: 1 });
    expect(trackState().x).toBe(-PAGE_WIDTH);
    expect(trackState().opacity).toBeLessThan(1);

    await act(() => jest.advanceTimersByTime(150));
    expect(trackState()).toEqual({ x: -PAGE_WIDTH, opacity: 1 });
  });

  it('mounts only the active day and its neighbours, keeping a non-adjacent departing day mounted until the glide finishes', async () => {
    expect([...mountedDayIndices({ dayCount: 14, activeIndex: 0, previousIndex: null })]).toEqual([
      0, 1,
    ]);
    expect(
      [...mountedDayIndices({ dayCount: 14, activeIndex: 5, previousIndex: 0 })].sort(
        (a, b) => a - b,
      ),
    ).toEqual([0, 4, 5, 6]);

    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined);
    jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});

    const fiveDays = Routine.parse({
      id: '01930000-0000-7000-8000-000000000101',
      name: 'Five day split',
      days: [
        {
          id: '01930000-0000-7000-8000-000000000102',
          name: 'Day A',
          exercises: [
            {
              id: '01930000-0000-7000-8000-000000000201',
              exerciseId: 'Barbell_Squat',
              sets: 3,
              reps: 8,
            },
          ],
        },
        { id: '01930000-0000-7000-8000-000000000103', name: 'Day B', exercises: [] },
        { id: '01930000-0000-7000-8000-000000000104', name: 'Day C', exercises: [] },
        { id: '01930000-0000-7000-8000-000000000105', name: 'Day D', exercises: [] },
        {
          id: '01930000-0000-7000-8000-000000000106',
          name: 'Day E',
          exercises: [
            {
              id: '01930000-0000-7000-8000-000000000205',
              exerciseId: 'Pullups',
              sets: 4,
              reps: 6,
            },
          ],
        },
      ],
    });

    const { rendered } = renderEditor(fiveDays, 'days');
    const view = await rendered;

    try {
      const track = screen.getByTestId(DAY_TRACK_TEST_ID);

      expect(track.children).toHaveLength(5);
      // Day A (active) and Day B (neighbour) mount; distant Day E does not.
      expect(screen.getByText('Day 1 of 5')).toBeOnTheScreen();
      expect(screen.queryByText('Day 5 of 5', { includeHiddenElements: true })).toBeNull();
      expect(
        screen.queryByRole('button', {
          name: 'Pullups, 4 sets of 6 reps',
          includeHiddenElements: true,
        }),
      ).toBeNull();

      // Measure Day A as tall (620) before jumping directly to unmounted Day E.
      const dayAPanel = track.children[0];

      if (dayAPanel instanceof Object) {
        await fireEvent(dayAPanel, 'layout', {
          nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 620 } },
        });
      }

      await fireEvent.press(screen.getByRole('tab', { name: 'Day E' }));
      // Mid-glide: Day E is now mounted and active, and departing Day A stays mounted until the spring settles.
      expect(screen.getByText('Day 5 of 5')).toBeOnTheScreen();
      expect(screen.getByText('Day 1 of 5', { includeHiddenElements: true })).toBeTruthy();

      const dayEPanel = screen.getByTestId(DAY_TRACK_TEST_ID).children[4];

      if (dayEPanel instanceof Object) {
        await fireEvent(dayEPanel, 'layout', {
          nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 240 } },
        });
      }

      const viewport = screen.getByTestId(DAY_TRACK_TEST_ID).parent;

      expect(viewport === null ? undefined : StyleSheet.flatten(viewport.props.style)?.height).toBe(
        620,
      );

      await act(() => jest.advanceTimersByTime(800));
      // After settling: departing Day A unmounts and viewport height settles to Day E's measured 240.
      expect(screen.queryByText('Day 1 of 5', { includeHiddenElements: true })).toBeNull();
      expect(viewport === null ? undefined : StyleSheet.flatten(viewport.props.style)?.height).toBe(
        240,
      );
    } finally {
      await view.unmount();
    }
  });

  it('hydrates long days in idle ticks without scrolling, pauses growth mid-drag, and resumes after drop', async () => {
    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined);
    jest.spyOn(Haptics, 'impactAsync').mockResolvedValue(undefined);

    const twenty = bundledCatalogue.exercises.slice(0, 20);
    const card = (number: number) => `${twenty[number - 1]?.name}, 3 sets of 10 reps`;

    const longDay = Routine.parse({
      id: '01930000-0000-7000-8000-000000000301',
      name: 'Long day',
      days: [
        {
          id: '01930000-0000-7000-8000-000000000302',
          name: 'Volume',
          exercises: twenty.map((exercise, i) => ({
            id: `01930000-0000-7000-8000-${String(400 + i).padStart(12, '0')}`,
            exerciseId: exercise.id,
            sets: 3,
            reps: 10,
          })),
        },
      ],
    });

    const { rendered } = renderEditor(longDay, 'days');
    const view = await rendered;

    try {
      // First paint mounts only the first 8 cards; card 20 is not mounted yet.
      expect(screen.getByLabelText(card(8))).toBeTruthy();
      expect(screen.queryByLabelText(card(9))).toBeNull();

      // Start dragging card 0 before any idle tick lands: hydration must pause during the drag.
      await act(async () => {
        sortableCallbacks('grid').onDragStart({
          key: '01930000-0000-7000-8000-000000000400',
          fromIndex: 0,
        });
      });

      await act(() => jest.advanceTimersByTime(600));
      expect(screen.queryByLabelText(card(9))).toBeNull();

      // Drop resumes idle-tick hydration until every card is mounted in the accessibility tree.
      await act(async () => {
        sortableCallbacks('grid').onDragMove({
          key: '01930000-0000-7000-8000-000000000400',
          fromIndex: 0,
          touchData: touch(0),
        });
        sortableCallbacks('grid').onDragMove({
          key: '01930000-0000-7000-8000-000000000400',
          fromIndex: 0,
          touchData: touch(40),
        });
        sortableCallbacks('grid').onDragEnd({
          key: '01930000-0000-7000-8000-000000000400',
          fromIndex: 0,
          toIndex: 0,
        });
      });

      await act(() => jest.advanceTimersByTime(350));
      expect(screen.getByLabelText(card(20))).toBeTruthy();
    } finally {
      await view.unmount();
    }
  });
});
