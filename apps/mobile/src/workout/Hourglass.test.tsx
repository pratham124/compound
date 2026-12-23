import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { drawnProps } from '../testing/animatedProps.ts';
import { Hourglass } from './Hourglass.tsx';

/** Where the top bulb's sand starts, in points from its rim: 7 is full, 46 is empty. */
const sandTop = () => Number(/^M0 ([\d.]+)Q/.exec(drawnProps('sand-top').d)?.[1]);

const glass = (left: number, reduceMotion: boolean) => (
  <Hourglass left={left} low={false} reduceMotion={reduceMotion} onAdjust={() => {}} />
);

const pass = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

it('slides the sand to a new level', async () => {
  const view = await render(glass(1, false));

  await view.rerender(glass(0.5, false));
  await pass(100);
  expect(sandTop()).toBeGreaterThan(7);
  expect(sandTop()).toBeLessThan(26.5);

  await pass(200);
  expect(sandTop()).toBeCloseTo(26.5);
});

it('jumps the sand to a new level under Reduce Motion', async () => {
  const view = await render(glass(1, true));

  await view.rerender(glass(0.5, true));
  await pass(20);
  expect(sandTop()).toBeCloseTo(26.5);
});

it.each([
  { button: '15 seconds more', pours: 'pour-top', still: 'pour-bottom' },
  { button: '15 seconds less', pours: 'pour-bottom', still: 'pour-top' },
])(
  'pours sand through the bulb that $button taps, then stops',
  async ({ button, pours, still }) => {
    await render(glass(0.5, false));
    await fireEvent.press(screen.getByRole('button', { name: button }));
    await pass(80);
    expect(drawnProps(pours).opacity).toBeGreaterThan(0.5);
    expect(drawnProps(still).opacity).toBe(0);

    await pass(300);
    expect(drawnProps(pours).opacity).toBe(0);
  },
);

it('pours nothing under Reduce Motion', async () => {
  await render(glass(0.5, true));
  await fireEvent.press(screen.getByRole('button', { name: '15 seconds more' }));
  await pass(80);

  expect(drawnProps('pour-top').opacity).toBe(0);
});
