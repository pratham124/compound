import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { AccessibilityInfo } from 'react-native';
import { ReduceMotion, ReducedMotionConfig } from 'react-native-reanimated';

import { currentStyle } from '../testing/animatedStyle.ts';
import { colors, motion } from '../theme/tokens.ts';
import { HOLD_FILL_TEST_ID, HoldToConfirmRow } from './HoldToConfirmRow.tsx';

const ONE_FRAME_MS = 16;

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('keeps the full hold duration and fades instead of instant-confirming when Reanimated Reduce Motion is active', async () => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const haptic = jest.spyOn(Haptics, 'notificationAsync').mockResolvedValue();
  const onConfirm = jest.fn();
  const onReleasedEarly = jest.fn();
  const onPressStart = jest.fn();

  const rendered = await render(
    <>
      <ReducedMotionConfig mode={ReduceMotion.Always} />
      <HoldToConfirmRow
        label="Delete workout"
        labelColor={colors.light.danger}
        tint={colors.light.dangerTint}
        durationMs={motion.holdToDeleteMs}
        disabled={false}
        accessibilityHint="Double-tap and hold to delete this workout"
        onConfirm={onConfirm}
        onReleasedEarly={onReleasedEarly}
        onPressStart={onPressStart}
      />
    </>,
  );

  try {
    await act(async () => undefined);
    await act(() => jest.advanceTimersByTime(ONE_FRAME_MS));

    const row = screen.getByRole('button', { name: 'Delete workout' });

    // Single tap under Reduce Motion must not confirm immediately.
    await fireEvent(row, 'pressIn');
    await act(() => jest.advanceTimersByTime(ONE_FRAME_MS));
    await fireEvent(row, 'pressOut');
    await fireEvent(row, 'press');
    await act(() => jest.advanceTimersByTime(motion.holdToDeleteMs));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(haptic).not.toHaveBeenCalled();
    expect(onReleasedEarly).toHaveBeenCalledTimes(1);

    // Holding for the full duration fades in and confirms only once the hold completes.
    await fireEvent(row, 'pressIn');
    await act(() => jest.advanceTimersByTime(motion.holdToDeleteMs / 2));

    expect(onConfirm).not.toHaveBeenCalled();
    const midStyle = currentStyle(screen.getByTestId(HOLD_FILL_TEST_ID));

    expect(midStyle.opacity).toBeGreaterThan(0.3);
    expect(midStyle.opacity).toBeLessThan(0.7);

    await act(() => jest.advanceTimersByTime(motion.holdToDeleteMs / 2 + ONE_FRAME_MS));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Warning);
  } finally {
    await rendered.unmount();
  }
});
