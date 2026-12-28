import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { colors, glassEdge, press } from '../theme/tokens.ts';
import { liquidGlassSupport } from './GlassIconButton.tsx';
import { HeaderBackButton, HeaderMenuButton } from './SheetCloseButton.tsx';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('HeaderMenuButton', () => {
  it('omits inner simulated glass when iOS Liquid Glass is available so the native header does not double-glass', async () => {
    jest.spyOn(liquidGlassSupport, 'isLiquidGlassAvailable').mockReturnValue(true);
    jest.spyOn(liquidGlassSupport, 'isGlassEffectAPIAvailable').mockReturnValue(true);
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);

    await render(<HeaderMenuButton label="Routine options" onPress={jest.fn()} />);
    await act(async () => undefined);

    const button = screen.getByRole('button', { name: 'Routine options' });

    await fireEvent(button, 'pressIn');
    const shell = button.children[0];

    expect(shell).not.toHaveStyle({ backgroundColor: colors.light.glass });
    expect(shell).not.toHaveStyle({ boxShadow: glassEdge(colors.light) });
    expect(shell).toHaveStyle({ transform: [{ scale: press.iconScale }] });
  });

  it('keeps simulated glass when Liquid Glass is unavailable', async () => {
    jest.spyOn(liquidGlassSupport, 'isLiquidGlassAvailable').mockReturnValue(false);
    jest.spyOn(liquidGlassSupport, 'isGlassEffectAPIAvailable').mockReturnValue(false);

    await render(<HeaderMenuButton label="Routine options" onPress={jest.fn()} />);

    const button = screen.getByRole('button', { name: 'Routine options' });
    const shell = button.children[0];

    expect(shell).toHaveStyle({
      backgroundColor: colors.light.glass,
      boxShadow: glassEdge(colors.light),
    });
  });
});

describe('HeaderBackButton', () => {
  it('renders a Back button that omits inner simulated glass under Liquid Glass and calls onPress', async () => {
    jest.spyOn(liquidGlassSupport, 'isLiquidGlassAvailable').mockReturnValue(true);
    jest.spyOn(liquidGlassSupport, 'isGlassEffectAPIAvailable').mockReturnValue(true);
    const onPress = jest.fn();

    await render(<HeaderBackButton onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Back' });
    const shell = button.children[0];

    expect(shell).not.toHaveStyle({ backgroundColor: colors.light.glass });
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('falls back to simulated glass when Liquid Glass is unavailable', async () => {
    jest.spyOn(liquidGlassSupport, 'isLiquidGlassAvailable').mockReturnValue(false);
    jest.spyOn(liquidGlassSupport, 'isGlassEffectAPIAvailable').mockReturnValue(false);

    await render(<HeaderBackButton onPress={jest.fn()} />);
    const shell = screen.getByRole('button', { name: 'Back' }).children[0];

    expect(shell).toHaveStyle({
      backgroundColor: colors.light.glass,
      boxShadow: glassEdge(colors.light),
    });
  });
});
