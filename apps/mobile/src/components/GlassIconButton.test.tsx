import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, Text } from 'react-native';

import { colors, glassEdge, glassShadow, layout, press, radius } from '../theme/tokens.ts';
import { GlassButton, GlassIconButton, liquidGlassSupport } from './GlassIconButton.tsx';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('GlassIconButton', () => {
  it('renders interactive Liquid Glass when both availability checks pass, keeping glyphPress inside the glass shell', async () => {
    jest.spyOn(liquidGlassSupport, 'isLiquidGlassAvailable').mockReturnValue(true);
    jest.spyOn(liquidGlassSupport, 'isGlassEffectAPIAvailable').mockReturnValue(true);
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);

    const onPress = jest.fn();

    await render(
      <GlassIconButton
        label="Close"
        diameter={36}
        depth="edge"
        glyphPress={press.glyph.close}
        onPress={onPress}
        glyph={<Text>X</Text>}
      />,
    );
    await act(async () => undefined);

    const button = screen.getByRole('button', { name: 'Close' });
    const surface = screen.getByTestId('glass-surface');

    expect(screen.queryByTestId('glass-fallback')).toBeNull();
    expect(surface.props.isInteractive).toBe(true);
    expect(surface.props.glassEffectStyle).toBe('regular');
    expect(surface.props.colorScheme).toBe('light');
    expect(button.props.hitSlop).toBe((layout.minTouch - 36) / 2);

    await fireEvent(button, 'pressIn');
    const glyph = within(surface).getByTestId('press-glyph');

    expect(glyph).toHaveStyle({ transform: [{ rotate: '90deg' }, { scale: 1 }] });
    expect(surface).not.toHaveStyle({ transform: [{ rotate: '90deg' }, { scale: 1 }] });

    await fireEvent(button, 'pressOut');
    expect(within(surface).getByTestId('press-glyph')).toHaveStyle({
      transform: [{ rotate: '0deg' }, { scale: 1 }],
    });

    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('falls back to simulated glass with lift or edge shadow when Liquid Glass is unavailable', async () => {
    jest.spyOn(liquidGlassSupport, 'isLiquidGlassAvailable').mockReturnValue(false);
    jest.spyOn(liquidGlassSupport, 'isGlassEffectAPIAvailable').mockReturnValue(true);

    await render(
      <GlassIconButton
        label="Search exercises"
        diameter={layout.headerButton}
        depth="lift"
        glyphPress={press.glyph.search}
        onPress={jest.fn()}
        glyph={<Text>S</Text>}
      />,
    );

    expect(screen.queryByTestId('glass-surface')).toBeNull();
    expect(screen.getByRole('button', { name: 'Search exercises' }).props.hitSlop).toBe(0);
    expect(screen.getByTestId('glass-fallback')).toHaveStyle({
      backgroundColor: colors.light.glass,
      boxShadow: glassShadow(colors.light),
      width: layout.headerButton,
      height: layout.headerButton,
    });

    await render(
      <GlassIconButton
        label="Back"
        diameter={36}
        depth="edge"
        onPress={jest.fn()}
        glyph={<Text>{'<'}</Text>}
      />,
    );

    expect(screen.getByTestId('glass-fallback')).toHaveStyle({
      backgroundColor: colors.light.glass,
      boxShadow: glassEdge(colors.light),
    });
  });

  it('also falls back when the runtime GlassEffect API is unavailable', async () => {
    jest.spyOn(liquidGlassSupport, 'isLiquidGlassAvailable').mockReturnValue(true);
    jest.spyOn(liquidGlassSupport, 'isGlassEffectAPIAvailable').mockReturnValue(false);

    await render(
      <GlassIconButton
        label="Close"
        diameter={36}
        depth="edge"
        onPress={jest.fn()}
        glyph={<Text>X</Text>}
      />,
    );

    expect(screen.queryByTestId('glass-surface')).toBeNull();
    expect(screen.getByTestId('glass-fallback')).toBeOnTheScreen();
  });

  it('supports a capsule GlassButton for text-bearing buttons like Rename routine', async () => {
    jest.spyOn(liquidGlassSupport, 'isLiquidGlassAvailable').mockReturnValue(false);
    jest.spyOn(liquidGlassSupport, 'isGlassEffectAPIAvailable').mockReturnValue(false);

    const onPress = jest.fn();

    await render(
      <GlassButton
        fit="capsule"
        diameter={36}
        depth="edge"
        label="Rename routine"
        accessibilityValue={{ text: 'Push pull' }}
        onPress={onPress}
      >
        <Text>Push pull</Text>
      </GlassButton>,
    );

    const button = screen.getByRole('button', { name: 'Rename routine' });

    expect(button).toHaveAccessibilityValue({ text: 'Push pull' });
    expect(button.props.hitSlop).toBe(4);
    expect(screen.getByTestId('glass-fallback')).toHaveStyle({
      minHeight: 36,
      borderRadius: radius.capsule,
      backgroundColor: colors.light.glass,
    });

    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
