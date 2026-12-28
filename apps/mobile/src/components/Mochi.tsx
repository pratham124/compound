import Animated, { type CSSAnimationKeyframes } from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Path, type EllipseProps } from 'react-native-svg';

import { motion, type Palette } from '../theme/tokens.ts';

/** `brand` is the pink mochi that means Ask Compound. `calm` is cream and sage with its eyes happily shut, so it doesn't look like that button. */
export type MochiProps = {
  palette: Palette;
  width: number;
  height: number;
} & ({ variant?: 'brand'; blinking: boolean } | { variant: 'calm' });

const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse);

const EYE_RADIUS = 2.2;

// One blink just after the hop lands, then one every loop.
const BLINK: CSSAnimationKeyframes<EllipseProps> = {
  '0%': { ry: EYE_RADIUS },
  '17%': { ry: EYE_RADIUS },
  '19%': { ry: 0.3 },
  '21%': { ry: EYE_RADIUS },
  '100%': { ry: EYE_RADIUS },
};

const BODY =
  'M27 7 C41 7 50.5 17.5 51.5 30 C52.3 40 46 46 27 46 C8 46 1.7 40 2.5 30 C3.5 17.5 13 7 27 7 Z';

const SHADE =
  'M3.2 34 C5.5 42 13 46 27 46 C41 46 48.5 42 50.8 34 C47 40.5 39 43 27 43 C15 43 7 40.5 3.2 34 Z';

function OpenEyes({ palette, blinking }: { palette: Palette; blinking: boolean }) {
  const blink = {
    animationName: blinking ? BLINK : 'none',
    animationDuration: motion.mochiBlinkLoopMs,
    animationIterationCount: 'infinite',
  } as const;

  return (
    <G>
      <AnimatedEllipse
        cx={20.5}
        cy={28.5}
        rx={EYE_RADIUS}
        ry={EYE_RADIUS}
        fill={palette.eyes}
        animatedProps={blink}
      />
      <AnimatedEllipse
        cx={33.5}
        cy={28.5}
        rx={EYE_RADIUS}
        ry={EYE_RADIUS}
        fill={palette.eyes}
        animatedProps={blink}
      />
    </G>
  );
}

const HAPPY_EYES = 'M17.6 29.4 Q20.5 25.4 23.4 29.4 M30.6 29.4 Q33.5 25.4 36.4 29.4';
const SMILE = 'M25.2 32.3 Q27 34.1 28.8 32.3';
const WARM_SMILE = 'M24.2 32 Q27 35.2 29.8 32';

function looksOf(palette: Palette, calm: boolean) {
  return calm
    ? {
        body: palette.calmMochi.body,
        outline: palette.accent,
        outlineWidth: 1.5,
        shade: palette.accent,
        shadeOpacity: 0.16,
        face: palette.calmMochi.face,
        smile: WARM_SMILE,
        cheekOpacity: 0.5,
      }
    : {
        body: palette.char,
        outline: palette.charEdge,
        outlineWidth: 1,
        shade: palette.charEdge,
        shadeOpacity: 0.35,
        face: palette.eyes,
        smile: SMILE,
        cheekOpacity: 0.55,
      };
}

export function Mochi(props: MochiProps) {
  const { palette, width, height } = props;
  const looks = looksOf(palette, props.variant === 'calm');

  return (
    <Svg
      width={width}
      height={height}
      viewBox="0 6 54 42"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      <Path
        testID="mochi-body"
        d={BODY}
        fill={looks.body}
        stroke={looks.outline}
        strokeWidth={looks.outlineWidth}
      />
      <Path d={SHADE} fill={looks.shade} opacity={looks.shadeOpacity} />
      <Ellipse
        cx={17}
        cy={16.5}
        rx={6.5}
        ry={3}
        rotation={-28}
        origin="17, 16.5"
        fill="#fff"
        opacity={0.6}
      />
      <Circle cx={31} cy={11.5} r={0.9} fill="#fff" opacity={0.6} />
      <Circle cx={36} cy={13.8} r={0.7} fill="#fff" opacity={0.55} />
      <Circle cx={27.5} cy={13.6} r={0.6} fill="#fff" opacity={0.5} />
      {props.variant === 'calm' ? (
        <Path
          testID="mochi-happy-eyes"
          d={HAPPY_EYES}
          stroke={looks.face}
          strokeWidth={1.7}
          fill="none"
          strokeLinecap="round"
        />
      ) : (
        <OpenEyes palette={palette} blinking={props.blinking} />
      )}
      <Ellipse
        cx={14.5}
        cy={32.5}
        rx={3.6}
        ry={2.1}
        fill={palette.blush}
        opacity={looks.cheekOpacity}
      />
      <Ellipse
        cx={39.5}
        cy={32.5}
        rx={3.6}
        ry={2.1}
        fill={palette.blush}
        opacity={looks.cheekOpacity}
      />
      <Path
        d={looks.smile}
        stroke={looks.face}
        strokeWidth={1.5}
        fill="none"
        strokeLinecap="round"
      />
    </Svg>
  );
}
