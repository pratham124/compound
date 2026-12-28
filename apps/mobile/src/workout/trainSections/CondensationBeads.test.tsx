import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { currentStyle } from '../../testing/animatedStyle.ts';
import { CondensationBeads } from './CondensationBeads.tsx';

const hidden = { includeHiddenElements: true };
const STEP_MS = 100;

/** How solid each bead gets, and how long it takes to come round again. */
const PEAKS = [0.24, 0.17, 0.15, 0.13];
const CYCLES_MS = [4400, 5600, 6200, 5100];

/** Too faint to see a bead move by. */
const UNSEEN = 0.01;

const beads = () =>
  screen.getAllByTestId('condensation-bead', hidden).map((element) => {
    const { opacity, transform } = currentStyle(element);
    const [{ translateY }, { scaleX }, { scaleY }] = transform;

    return { opacity: Number(opacity), y: Number(translateY), scaleX, scaleY };
  });

async function passTime(ms: number, eachStep: () => void = () => {}) {
  for (let elapsed = 0; elapsed < ms; elapsed += STEP_MS) {
    await act(() => jest.advanceTimersByTime(STEP_MS));
    eachStep();
  }
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('slides each bead down at its own pace, and only takes it back to the top out of sight', async () => {
  await render(<CondensationBeads moving />);
  let last = beads();
  let elapsed = 0;
  const resets: number[][] = PEAKS.map(() => []);
  const seen = PEAKS.map(() => ({ opacity: 0, y: 0, stretched: false }));

  // Long enough for every bead to come round twice.
  await passTime(9600, () => {
    elapsed += STEP_MS;

    for (const [index, now] of beads().entries()) {
      const before = last[index] ?? now;
      const most = seen[index] ?? { opacity: 0, y: 0, stretched: false };

      if (now.y < before.y - 0.01) {
        expect(before.opacity).toBeLessThan(UNSEEN);
        // Up to one step into forming again.
        expect(now.opacity).toBeLessThan((PEAKS[index] ?? 0) * 0.4);
        resets[index]?.push(elapsed);
      } else {
        // No step big enough to look like a jump.
        expect(now.y - before.y).toBeLessThan(4);
      }

      most.opacity = Math.max(most.opacity, now.opacity);

      if (now.opacity > UNSEEN) {
        most.y = Math.max(most.y, now.y);
        most.stretched ||= now.scaleX < 0.93 && now.scaleY > 1.11;
      }
    }

    last = beads();
  });

  for (const [index, most] of seen.entries()) {
    expect(most.opacity).toBeCloseTo(PEAKS[index] ?? 0, 3);
    expect(most.y).toBeGreaterThan(30);
    expect(most.y).toBeLessThanOrEqual(36);
    expect(most.stretched).toBe(true);

    const [first = 0, second = 0] = resets[index] ?? [];

    expect(Math.abs(second - first - (CYCLES_MS[index] ?? 0))).toBeLessThanOrEqual(2 * STEP_MS);
  }
});

it('stops where it is when Train is left, and carries on from there', async () => {
  const { rerender } = await render(<CondensationBeads moving />);

  // The first bead is part of the way down.
  await passTime(2800);
  await rerender(<CondensationBeads moving={false} />);
  const left = beads();

  expect(left[0]?.y).toBeGreaterThan(3);
  await passTime(3000);
  expect(beads()).toEqual(left);

  await rerender(<CondensationBeads moving />);
  await passTime(STEP_MS);
  expect(Math.abs((beads()[0]?.y ?? 0) - (left[0]?.y ?? 0))).toBeLessThan(4);
  await passTime(400);
  expect(beads()[0]?.y).toBeGreaterThan((left[0]?.y ?? 0) + 3);
});

it('shows all four beads, formed and perfectly still, under Reduce Motion', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  await render(<CondensationBeads moving />);
  await act(async () => undefined);
  await passTime(STEP_MS);
  const resting = beads();

  expect(resting.map(({ opacity }) => opacity)).toEqual(PEAKS);
  expect(resting.every(({ scaleX, scaleY }) => scaleX === 1 && scaleY === 1)).toBe(true);
  await passTime(6500, () => expect(beads()).toEqual(resting));
});

it('is not there for a screen reader', async () => {
  await render(<CondensationBeads moving={false} />);

  expect(screen.getByTestId('condensation', hidden)).toBeTruthy();
  expect(screen.queryByTestId('condensation')).toBeNull();
});
