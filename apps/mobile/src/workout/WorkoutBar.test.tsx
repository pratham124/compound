import { fireEvent, render, screen } from '@testing-library/react-native';

import { colors } from '../theme/tokens.ts';
import { WorkoutBar } from './WorkoutBar.tsx';

const palette = colors.light;

function rgba(hex: string) {
  const [red, green, blue] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

  return `rgba(${red}, ${green}, ${blue}, 1)`;
}

function bar(overrides: Partial<Parameters<typeof WorkoutBar>[0]> = {}) {
  return (
    <WorkoutBar
      startedAt={1000}
      done={0}
      total={4}
      segments={[2, 2]}
      error={false}
      finishing={false}
      onFinish={() => {}}
      onRetry={() => {}}
      {...overrides}
    />
  );
}

describe('Finish button', () => {
  it('has the soft look while sets are left', async () => {
    await render(bar({ done: 3 }));
    expect(screen.getByText('Finish')).toHaveStyle({ color: rgba(palette.accent) });
  });

  it('turns solid, with light text, once every set is done', async () => {
    await render(bar({ done: 4 }));
    expect(screen.getByText('Finish')).toHaveStyle({ color: rgba(palette.onAccent) });
  });

  it('keeps the soft look when there are no sets', async () => {
    await render(bar({ done: 0, total: 0, segments: [] }));
    expect(screen.getByText('Finish')).toHaveStyle({ color: rgba(palette.accent) });
  });

  it('still finishes the workout when pressed', async () => {
    const onFinish = jest.fn();
    await render(bar({ done: 4, onFinish }));
    await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});

describe('Save failed banner', () => {
  it('offers a retry that works', async () => {
    const onRetry = jest.fn();
    await render(bar({ error: true, onRetry }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save failed. Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows no retry while saving works', async () => {
    await render(bar());
    expect(screen.queryByText('Save failed. Retry')).toBeNull();
  });
});
