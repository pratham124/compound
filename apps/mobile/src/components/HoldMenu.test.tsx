import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createRef } from 'react';
import { AccessibilityInfo } from 'react-native';

import { HoldMenu } from './HoldMenu.tsx';

type MeasureCallback = (x: number, y: number, width: number, height: number) => void;

const ACTIONS = [
  { id: 'swap', title: 'Swap exercise' },
  { id: 'remove', title: 'Remove', tone: 'danger' },
] as const;

describe('HoldMenu', () => {
  it('waits for anchor measurement before showing, then opens below with top-right origin', async () => {
    let resolveMeasure: MeasureCallback | null = null;
    const anchor = createRef<{ measureInWindow: (cb: MeasureCallback) => void }>();

    anchor.current = {
      measureInWindow: (cb) => {
        resolveMeasure = cb;
      },
    };

    const onAction = jest.fn();
    const onDismiss = jest.fn();

    await render(
      <HoldMenu
        anchor={anchor}
        visible
        actions={ACTIONS}
        onAction={onAction}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.queryAllByRole('menuitem')).toEqual([]);
    expect(screen.queryByTestId('hold-menu-card')).toBeNull();

    await act(async () => {
      resolveMeasure?.(20, 120, 350, 56);
    });

    const card = screen.getByTestId('hold-menu-card');

    expect(card).toHaveStyle({ transformOrigin: 'top right', elevation: 8 });
    expect(screen.getAllByRole('menuitem').map((item) => item.props.accessibilityLabel)).toEqual([
      'Swap exercise',
      'Remove',
    ]);

    await fireEvent.press(screen.getByRole('menuitem', { name: 'Swap exercise' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith('swap');
  });

  it('leaves on a tap outside or Android back, and is only closed once it has gone', async () => {
    jest.useFakeTimers();

    try {
      for (const close of [
        () => fireEvent.press(screen.getByRole('button', { name: 'Close menu' })),
        () => fireEvent(screen.getByTestId('hold-menu'), 'requestClose'),
      ]) {
        const onDismiss = jest.fn();

        await render(
          <HoldMenu
            anchor={{ current: { measureInWindow: (cb) => cb(20, 120, 350, 56) } }}
            visible
            actions={ACTIONS}
            onAction={jest.fn()}
            onDismiss={onDismiss}
          />,
        );
        await close();

        expect(screen.queryByTestId('hold-menu-card')).toBeNull();
        expect(onDismiss).not.toHaveBeenCalled();
        await act(() => jest.advanceTimersByTime(120));
        expect(onDismiss).toHaveBeenCalledTimes(1);
      }
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows an action that already holds without letting it be chosen', async () => {
    const onAction = jest.fn();

    await render(
      <HoldMenu
        anchor={{ current: { measureInWindow: (cb) => cb(20, 120, 350, 56) } }}
        visible
        actions={[{ id: 'active', title: 'Active routine', icon: 'check', disabled: true }]}
        onAction={onAction}
        onDismiss={jest.fn()}
      />,
    );
    const item = screen.getByRole('menuitem', { name: 'Active routine' });

    expect(item).toBeDisabled();
    await fireEvent.press(item);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('moves a screen reader to its first action when it opens', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockReturnValue();

    await render(
      <HoldMenu
        anchor={{ current: { measureInWindow: (cb) => cb(20, 120, 350, 56) } }}
        visible
        actions={ACTIONS}
        onAction={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );
    await fireEvent(screen.getByTestId('hold-menu'), 'show');

    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith(
      expect.objectContaining({
        props: expect.objectContaining({ accessibilityLabel: 'Swap exercise' }),
      }),
      'focus',
    );
    focus.mockRestore();
  });

  it('opens above the anchor with bottom-right origin when near the bottom of the screen', async () => {
    const anchor = createRef<{ measureInWindow: (cb: MeasureCallback) => void }>();

    anchor.current = {
      measureInWindow: (cb) => cb(20, 1200, 350, 56),
    };

    await render(
      <HoldMenu
        anchor={anchor}
        visible
        actions={ACTIONS}
        onAction={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );

    expect(screen.getByTestId('hold-menu-card')).toHaveStyle({ transformOrigin: 'bottom right' });
  });
});
