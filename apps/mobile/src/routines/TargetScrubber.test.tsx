import * as Haptics from 'expo-haptics';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ScrollView, StyleSheet } from 'react-native';

import { TARGET_REPS, TARGET_SETS } from './routine.ts';
import { SLOT, TargetScrubber, visibleSlotRange } from './TargetScrubber.tsx';

afterEach(() => {
  jest.restoreAllMocks();
});

function haptics() {
  return {
    selection: jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined),
    impact: jest.spyOn(Haptics, 'impactAsync').mockResolvedValue(undefined),
  };
}

const sets = (value: number, onChange: (next: number) => void) => (
  <TargetScrubber
    label="Sets"
    unit="set"
    value={value}
    min={TARGET_SETS.min}
    max={TARGET_SETS.max}
    onChange={onChange}
  />
);

const reps = (value: number, onChange: (next: number) => void) => (
  <TargetScrubber
    label="Reps"
    unit="rep"
    value={value}
    min={TARGET_REPS.min}
    max={TARGET_REPS.max}
    onChange={onChange}
  />
);

const at = (index: number, velocity = 0) => ({
  nativeEvent: { contentOffset: { x: index * SLOT, y: 0 }, velocity: { x: velocity, y: 0 } },
});

it('draws only numbers inside min and max, and clamps the adjustable actions with a selection haptic', async () => {
  const { selection, impact } = haptics();
  const onChange = jest.fn();
  const rendered = await render(sets(1, onChange));

  try {
    expect(screen.queryByRole('button', { name: '0 sets' })).toBeNull();
    expect(screen.getByRole('button', { name: '3 sets' })).toBeTruthy();

    await fireEvent(screen.getByRole('adjustable', { name: 'Sets' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'decrement' },
    });
    expect(onChange).toHaveBeenLastCalledWith(1);
    await fireEvent(screen.getByRole('adjustable', { name: 'Sets' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'magicTap' },
    });
    expect(onChange).toHaveBeenCalledTimes(1);

    await rendered.rerender(sets(10, onChange));
    expect(screen.queryByRole('button', { name: '11 sets' })).toBeNull();
    expect(screen.getByRole('button', { name: '8 sets' })).toBeTruthy();
    await fireEvent(screen.getByRole('adjustable', { name: 'Sets' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'increment' },
    });
    expect(onChange).toHaveBeenLastCalledWith(10);
    expect(selection).toHaveBeenCalledTimes(2);
    expect(impact).not.toHaveBeenCalled();
  } finally {
    await rendered.unmount();
  }
});

it('commits the number a swipe settles on, with a selection haptic for each number it passes under the pill', async () => {
  const { selection } = haptics();
  const onChange = jest.fn();
  const rendered = await render(reps(10, onChange));
  const strip = screen.getByTestId('Reps strip');

  try {
    await fireEvent(strip, 'scrollBeginDrag', at(9));
    await fireEvent.scroll(strip, at(10));
    await fireEvent.scroll(strip, at(11));
    expect(selection).toHaveBeenCalledTimes(2);
    await fireEvent(strip, 'scrollEndDrag', at(11, 1.5));
    expect(onChange).not.toHaveBeenCalled();

    await fireEvent(strip, 'momentumScrollEnd', at(14));
    expect(onChange.mock.calls).toEqual([[15]]);
  } finally {
    await rendered.unmount();
  }
});

it('commits a drag released without a flick where it stops', async () => {
  haptics();
  const onChange = jest.fn();
  const rendered = await render(reps(10, onChange));
  const strip = screen.getByTestId('Reps strip');

  try {
    await fireEvent(strip, 'scrollBeginDrag', at(9));
    await fireEvent(strip, 'scrollEndDrag', at(6));
    expect(onChange.mock.calls).toEqual([[7]]);
  } finally {
    await rendered.unmount();
  }
});

it('waits for momentum settle when a slow release lands mid-slot so snapToInterval finishes', async () => {
  haptics();
  const onChange = jest.fn();
  const rendered = await render(reps(10, onChange));
  const strip = screen.getByTestId('Reps strip');

  try {
    await fireEvent(strip, 'scrollBeginDrag', at(9));
    await fireEvent(strip, 'scrollEndDrag', {
      nativeEvent: { contentOffset: { x: 6.4 * SLOT, y: 0 }, velocity: { x: 0, y: 0 } },
    });
    expect(onChange).not.toHaveBeenCalled();

    await fireEvent(strip, 'momentumScrollEnd', at(6));
    expect(onChange.mock.calls).toEqual([[7]]);
  } finally {
    await rendered.unmount();
  }
});

it('scrolls to a tapped neighbour and commits it', async () => {
  const { selection } = haptics();
  const onChange = jest.fn();
  const rendered = await render(sets(3, onChange));

  try {
    await fireEvent.press(screen.getByRole('button', { name: '5 sets' }));
    expect(onChange).toHaveBeenLastCalledWith(5);
    expect(selection).toHaveBeenCalledTimes(1);
  } finally {
    await rendered.unmount();
  }
});

it('offers reps up to the 999-rep target ceiling and no further', async () => {
  haptics();
  const onChange = jest.fn();
  const rendered = await render(reps(998, onChange));

  try {
    expect(screen.queryByRole('button', { name: '1000 reps' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '999 reps' }));
    expect(onChange).toHaveBeenLastCalledWith(999);

    await rendered.rerender(reps(999, onChange));
    expect(screen.getByRole('adjustable', { name: 'Reps' })).toHaveAccessibilityValue({
      min: 1,
      max: 999,
      now: 999,
      text: '999 reps',
    });
    expect(screen.queryByRole('button', { name: '1000 reps' })).toBeNull();
    await fireEvent(screen.getByRole('adjustable', { name: 'Reps' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'increment' },
    });
    expect(onChange).toHaveBeenLastCalledWith(999);
  } finally {
    await rendered.unmount();
  }
});

describe('typing a target on the centre number', () => {
  async function typeInto(value: number, text: string, finish: 'submitEditing' | 'blur') {
    haptics();
    const onChange = jest.fn();
    const rendered = await render(reps(value, onChange));

    expect(screen.getByRole('adjustable', { name: 'Reps' })).toHaveProp(
      'accessibilityHint',
      'Opens a number pad to type the value.',
    );
    await fireEvent.press(screen.getByRole('button', { name: `${value} reps` }));

    const field = screen.getByDisplayValue(String(value));

    expect(field).toHaveProp('keyboardType', 'number-pad');
    await fireEvent.changeText(field, text);
    await fireEvent(field, finish);

    return { onChange, rendered, field };
  }

  it.each([
    ['submitEditing', '120', 120],
    ['blur', '45', 45],
    ['submitEditing', '5000', 999],
    ['blur', '0', 1],
  ] as const)('commits on %s: typing "%s" sets %i', async (finish, text, expected) => {
    const { onChange, rendered } = await typeInto(10, text, finish);

    try {
      expect(onChange.mock.calls).toEqual([[expected]]);
      expect(screen.queryByDisplayValue(text)).toBeNull();
    } finally {
      await rendered.unmount();
    }
  });

  it.each(['', '  ', '1.5', '-3', 'abc'])(
    'keeps the previous value when the typed text is %j',
    async (text) => {
      const { onChange, rendered } = await typeInto(10, text, 'blur');

      try {
        expect(onChange).not.toHaveBeenCalled();
        expect(screen.getByRole('adjustable', { name: 'Reps' })).toHaveAccessibilityValue({
          now: 10,
        });
      } finally {
        await rendered.unmount();
      }
    },
  );

  it('commits once when submit is followed by blur', async () => {
    const { onChange, rendered, field } = await typeInto(10, '30', 'submitEditing');

    try {
      await fireEvent(field, 'blur');
      expect(onChange).toHaveBeenCalledTimes(1);
    } finally {
      await rendered.unmount();
    }
  });

  it('opens from VoiceOver activate, and clamps typed sets to 1 to 10', async () => {
    haptics();
    const onChange = jest.fn();
    const rendered = await render(sets(3, onChange));

    try {
      await fireEvent(screen.getByRole('adjustable', { name: 'Sets' }), 'accessibilityAction', {
        nativeEvent: { actionName: 'activate' },
      });
      await fireEvent.changeText(screen.getByDisplayValue('3'), '50');
      await fireEvent(screen.getByDisplayValue('50'), 'submitEditing');
      expect(onChange).toHaveBeenLastCalledWith(10);
    } finally {
      await rendered.unmount();
    }
  });

  it('stops being one atomic element while the number pad field is open, so a screen reader can reach it', async () => {
    haptics();

    const rendered = await render(reps(10, () => {}));

    try {
      expect(screen.getByRole('adjustable', { name: 'Reps' })).toHaveProp('accessible', true);
      await fireEvent.press(screen.getByRole('button', { name: '10 reps' }));
      expect(screen.getByDisplayValue('10')).toHaveProp('accessibilityLabel', 'Reps');
      expect(screen.queryByRole('adjustable', { name: 'Reps' })).toBeNull();
      await fireEvent(screen.getByDisplayValue('10'), 'blur');
      expect(screen.getByRole('adjustable', { name: 'Reps' })).toHaveProp('accessible', true);
    } finally {
      await rendered.unmount();
    }
  });

  it('drops the typed text when a neighbour is tapped instead', async () => {
    haptics();
    const onChange = jest.fn();
    const rendered = await render(reps(10, onChange));

    try {
      await fireEvent.press(screen.getByRole('button', { name: '10 reps' }));

      const field = screen.getByDisplayValue('10');

      await fireEvent.changeText(field, '400');
      await fireEvent.press(screen.getByRole('button', { name: '12 reps' }));
      await fireEvent(field, 'blur');
      expect(onChange.mock.calls).toEqual([[12]]);
    } finally {
      await rendered.unmount();
    }
  });
});

describe('resting on its value after a remount', () => {
  /** Where iOS leaves the strip: `contentOffset`, clamped to the furthest the content can scroll inside the viewport. */
  function restingOffset(viewport: number) {
    const { contentOffset, contentContainerStyle } = screen.getByTestId('Sets strip').props;

    return Math.min(contentOffset.x, contentContainerStyle.width - viewport);
  }

  it.each([1, 5, 9, 10])(
    'mounts with %i sets centred under the pill before and after the strip is measured',
    async (value) => {
      haptics();
      const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
      const snap = (value - TARGET_SETS.min) * SLOT;
      const first = await render(sets(3, () => {}));

      await first.unmount();

      const rendered = await render(sets(value, () => {}));

      try {
        expect(restingOffset(290)).toBe(snap);
        await fireEvent(screen.getByRole('adjustable', { name: 'Sets' }), 'layout', {
          nativeEvent: { layout: { x: 0, y: 0, width: 290, height: 52 } },
        });
        expect(restingOffset(290)).toBe(snap);
        expect(scrollTo).toHaveBeenLastCalledWith({ x: snap, animated: false });
      } finally {
        await rendered.unmount();
      }
    },
  );
});

describe('lazy slot window and resting mode', () => {
  it('mounts only the viewport slots at rest and widens to the full drag window when engaged', async () => {
    haptics();

    expect(visibleSlotRange({ centre: 50, min: 1, max: 999, width: 290, engaged: false })).toEqual({
      first: 47,
      last: 53,
    });
    expect(visibleSlotRange({ centre: 50, min: 1, max: 999, width: 290, engaged: true })).toEqual({
      first: 34,
      last: 66,
    });

    const rendered = await render(reps(50, () => {}));

    try {
      await fireEvent(screen.getByRole('adjustable', { name: 'Reps' }), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 290, height: 52 } },
      });

      expect(screen.getByRole('button', { name: '53 reps' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: '60 reps' })).toBeNull();

      await fireEvent(screen.getByTestId('Reps strip'), 'scrollBeginDrag', at(49));
      expect(screen.getByRole('button', { name: '60 reps' })).toBeTruthy();
    } finally {
      await rendered.unmount();
    }
  });

  it('skips the ScrollView strip when interactive is false, still handles VoiceOver actions, and promotes on activate or touch', async () => {
    const { selection } = haptics();
    const onChange = jest.fn();

    const first = await render(
      <TargetScrubber
        label="Reps"
        unit="rep"
        value={10}
        min={TARGET_REPS.min}
        max={TARGET_REPS.max}
        interactive={false}
        onChange={onChange}
      />,
    );

    try {
      expect(screen.queryByTestId('Reps strip')).toBeNull();
      expect(screen.getByText('10', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByText('9', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByText('11', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByRole('adjustable', { name: 'Reps' })).toHaveAccessibilityValue({
        min: 1,
        max: 999,
        now: 10,
        text: '10 reps',
      });

      await fireEvent(screen.getByRole('adjustable', { name: 'Reps' }), 'accessibilityAction', {
        nativeEvent: { actionName: 'increment' },
      });
      expect(onChange).toHaveBeenLastCalledWith(11);
      expect(selection).toHaveBeenCalledTimes(1);

      await fireEvent(screen.getByRole('adjustable', { name: 'Reps' }), 'accessibilityAction', {
        nativeEvent: { actionName: 'activate' },
      });
      expect(screen.getByTestId('Reps strip')).toBeTruthy();
      expect(screen.getByDisplayValue('10')).toBeTruthy();
    } finally {
      await first.unmount();
    }

    const second = await render(
      <TargetScrubber
        label="Reps"
        unit="rep"
        value={10}
        min={TARGET_REPS.min}
        max={TARGET_REPS.max}
        interactive={false}
        onChange={onChange}
      />,
    );

    try {
      expect(screen.queryByTestId('Reps strip')).toBeNull();
      await fireEvent(screen.getByRole('adjustable', { name: 'Reps' }), 'touchStart');
      expect(screen.getByTestId('Reps strip')).toBeTruthy();
    } finally {
      await second.unmount();
    }
  });
});

it('caps three-digit slot labels tightly enough to fit inside SLOT at large text sizes in both interactive and resting modes', async () => {
  haptics();

  for (const interactive of [true, false]) {
    const rendered = await render(
      <TargetScrubber
        label="Reps"
        unit="rep"
        value={999}
        min={TARGET_REPS.min}
        max={TARGET_REPS.max}
        interactive={interactive}
        onChange={() => {}}
      />,
    );

    try {
      const threeDigit = screen.getByText('999', { includeHiddenElements: true });
      const threeDigitStyle = StyleSheet.flatten(threeDigit.props.style);

      expect(threeDigitStyle.fontSize).toBeLessThan(20);
      expect(threeDigit.props.maxFontSizeMultiplier).toBeLessThanOrEqual(1.2);
      expect(threeDigitStyle.fontSize * threeDigit.props.maxFontSizeMultiplier).toBeLessThanOrEqual(
        20,
      );
    } finally {
      await rendered.unmount();
    }
  }
});
