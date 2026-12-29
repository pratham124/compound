import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

import { press } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { WRAPPER_OFF_MS } from './loggerMotion.ts';
import {
  BAR_HEIGHT,
  BODY_HEIGHT,
  BODY_TOP,
  crimpPath,
  crimpRidges,
  drizzlePath,
  flapPaths,
  labelVisible,
  labelX,
  LABEL_HEIGHT,
  LABEL_TOP,
  LABEL_WIDTH,
  proteinBarLayout,
  tearX,
  wrapperPath,
  type ProteinBarLayout,
} from './proteinBarLayout.ts';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedRect = Animated.createAnimatedComponent(Rect);
const AnimatedG = Animated.createAnimatedComponent(G);

const TEAR_SPRING = { damping: 20, stiffness: 320, mass: 0.5 };
const UNTEAR = { duration: 200, easing: Easing.bezier(...press.easing) };
const FLIP = { duration: 160, easing: Easing.out(Easing.cubic) };
const FLIP_DELAY_MS = 90;
const WRAPPER_ON_MS = 200;
const CRUMBS_MS = 150;
const SLIDE_OFF = 12;

// Reduce Motion would snap this to its end value, but a fade is the reduced-motion design.
const FADE = { duration: 150, reduceMotion: ReduceMotion.Never };
const LABEL_FADE_MS = 120;

type ProteinBarProps = {
  done: number;
  total: number;
  segments: readonly number[];
  style?: StyleProp<ViewStyle>;
};

export function ProteinBar({ done, total, segments, style }: ProteinBarProps) {
  const [width, setWidth] = useState(0);

  function onLayout(event: LayoutChangeEvent) {
    setWidth(event.nativeEvent.layout.width);
  }

  return (
    <View onLayout={onLayout} style={[styles.root, style]}>
      {width === 0 ? null : (
        <Bar key={Math.round(width)} width={width} done={done} total={total} segments={segments} />
      )}
    </View>
  );
}

type BarProps = { width: number; done: number; total: number; segments: readonly number[] };

function Bar({ width, done, total, segments }: BarProps) {
  const { palette } = useAppearance();
  const colours = palette.proteinBar;
  const reduceMotion = useReducedMotion();
  const layout = useMemo(() => proteinBarLayout({ width, segments }), [width, segments]);
  const target = tearX({ layout, done });
  const full = layout.chunks.length > 0 && done >= total;

  const tear = useSharedValue(target);
  const flip = useSharedValue(1);
  const gone = useSharedValue(full ? 1 : 0);
  const crumbs = useSharedValue(full ? 1 : 0);
  const crossfade = useSharedValue(1);
  const previous = useRef({ done, full, target });

  useEffect(() => {
    const before = previous.current;
    previous.current = { done, full, target };
    const rose = done > before.done;

    // SetRow skips its own tick haptic for the set that completes the workout, so this is the only one.
    if (rose && full) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }

    if (done === before.done && full === before.full) {
      if (target !== before.target) {
        tear.set(reduceMotion ? target : withTiming(target, UNTEAR));
      }

      return;
    }

    if (reduceMotion) {
      tear.set(target);
      gone.set(withTiming(full ? 1 : 0, FADE));
      crumbs.set(withTiming(full ? 1 : 0, FADE));
      crossfade.set(0.4);
      crossfade.set(withTiming(1, FADE));

      return;
    }

    if (rose) {
      tear.set(withSpring(target, TEAR_SPRING));
      flip.set(0);
      flip.set(withDelay(FLIP_DELAY_MS, withTiming(1, FLIP)));
    } else {
      tear.set(withTiming(target, UNTEAR));
    }

    if (full) {
      gone.set(withTiming(1, { duration: WRAPPER_OFF_MS }));
      crumbs.set(withDelay(WRAPPER_OFF_MS, withTiming(1, { duration: CRUMBS_MS })));
    } else if (before.full) {
      gone.set(withTiming(0, { duration: WRAPPER_ON_MS }));
      crumbs.set(withTiming(0, { duration: WRAPPER_ON_MS }));
    }
  }, [done, full, target, reduceMotion, tear, flip, gone, crumbs, crossfade]);

  const wrapperStyle = useAnimatedStyle(() => ({
    opacity: (1 - gone.get()) * crossfade.get(),
    transform: [{ translateX: reduceMotion ? 0 : gone.get() * SLIDE_OFF }],
  }));

  const crumbsStyle = useAnimatedStyle(() => ({ opacity: crumbs.get() }));

  return (
    <View style={styles.canvas}>
      <Svg width={width} height={BAR_HEIGHT} accessible={false}>
        <Defs>
          <LinearGradient id="chunk" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colours.chocTop} />
            <Stop offset="0.5" stopColor={colours.choc} />
            <Stop offset="1" stopColor={colours.chocDark} />
          </LinearGradient>
        </Defs>
        <Base layout={layout} groove={colours.groove} />
        {layout.chunks.map((chunk) => (
          <G key={chunk.x}>
            <Rect
              x={chunk.x}
              y={BODY_TOP + 2}
              width={chunk.width}
              height={BODY_HEIGHT - 4}
              rx={2.5}
              fill="url(#chunk)"
            />
            <Rect
              x={chunk.x + 1.5}
              y={BODY_TOP + 3}
              width={Math.max(0, chunk.width - 3)}
              height={2}
              rx={1}
              fill={colours.chocTop}
              opacity={0.9}
            />
          </G>
        ))}
        {layout.chunks.length === 0 ? null : (
          <Path
            d={drizzlePath(layout)}
            fill="none"
            stroke={colours.drizzle}
            strokeWidth={1.4}
            strokeLinecap="round"
            opacity={0.85}
          />
        )}
      </Svg>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, crumbsStyle]}>
        <Svg width={width} height={BAR_HEIGHT} accessible={false}>
          <Circle cx={layout.x1 + 3} cy={BODY_TOP + BODY_HEIGHT - 1} r={1.4} fill={colours.choc} />
          <Circle cx={layout.x1 + 6.5} cy={BODY_TOP + BODY_HEIGHT + 2} r={1} fill={colours.choc} />
          <Circle cx={layout.x0 - 4} cy={BODY_TOP + BODY_HEIGHT} r={1.2} fill={colours.choc} />
        </Svg>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, wrapperStyle]}>
        <Wrapper layout={layout} tear={tear} flip={flip} initialTear={target} />
      </Animated.View>
    </View>
  );
}

function Base({ layout, groove }: { layout: ProteinBarLayout; groove: string }) {
  const empty = layout.chunks.length === 0;

  return (
    <Rect
      x={layout.x0}
      y={BODY_TOP + 1}
      width={layout.x1 - layout.x0}
      height={BODY_HEIGHT - 2}
      rx={4}
      fill={empty ? 'none' : groove}
      stroke={empty ? groove : 'none'}
      strokeWidth={1}
    />
  );
}

type WrapperProps = {
  layout: ProteinBarLayout;
  tear: SharedValue<number>;
  flip: SharedValue<number>;
  initialTear: number;
};

function Wrapper({ layout, tear, flip, initialTear }: WrapperProps) {
  const { palette } = useAppearance();
  const colours = palette.proteinBar;
  const { x0, x1, width } = layout;
  const lx = labelX(layout);

  const bodyProps = useAnimatedProps(() => ({ d: wrapperPath({ layout, tear: tear.get() }) }));

  const sheenProps = useAnimatedProps(() => {
    const start = Math.max(tear.get(), x0) + 3;

    return { x: start, width: Math.max(0, x1 - start - 3) };
  });

  const labelOn = useSharedValue(labelVisible({ layout, tear: initialTear }) ? 1 : 0);

  useAnimatedReaction(
    () => labelVisible({ layout, tear: tear.get() }),
    (visible, before) => {
      if (visible !== before) {
        labelOn.set(withTiming(visible ? 1 : 0, { duration: LABEL_FADE_MS }));
      }
    },
    [layout],
  );

  const labelProps = useAnimatedProps(() => ({ opacity: labelOn.get() }));
  const leftCrimpProps = useAnimatedProps(() => ({ opacity: tear.get() <= x0 ? 1 : 0 }));

  const flapGroupProps = useAnimatedProps(() => ({
    opacity: tear.get() > x0 && tear.get() < width ? 1 : 0,
  }));

  const flapFillProps = useAnimatedProps(() => ({
    d: flapPaths({ tear: tear.get(), open: flip.get() }).fill,
  }));

  const flapFoldProps = useAnimatedProps(() => ({
    d: flapPaths({ tear: tear.get(), open: flip.get() }).folds,
  }));

  return (
    <Svg width={width} height={BAR_HEIGHT} accessible={false}>
      <Defs>
        <LinearGradient id="foil" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colours.wrapTop} />
          <Stop offset="0.55" stopColor={colours.wrapMid} />
          <Stop offset="1" stopColor={colours.wrapBot} />
        </LinearGradient>
      </Defs>
      <AnimatedPath animatedProps={bodyProps} fill="url(#foil)" />
      <AnimatedRect
        animatedProps={sheenProps}
        y={BODY_TOP + 2}
        height={3}
        rx={1.5}
        fill="#FFFFFF"
        opacity={0.22}
      />
      <AnimatedG animatedProps={labelProps}>
        <Rect
          x={lx}
          y={LABEL_TOP}
          width={LABEL_WIDTH}
          height={LABEL_HEIGHT}
          rx={4}
          fill={colours.foilIn}
          opacity={0.9}
        />
        <SvgText
          x={lx + LABEL_WIDTH / 2}
          y={LABEL_TOP + 6.4}
          fontSize={6.5}
          fontWeight="700"
          textAnchor="middle"
          fill={colours.wrapBot}
          letterSpacing={0.6}
        >
          PROTEIN
        </SvgText>
      </AnimatedG>
      <Crimp x={x1} direction={1} colours={colours} />
      <AnimatedG animatedProps={leftCrimpProps}>
        <Crimp x={x0} direction={-1} colours={colours} />
      </AnimatedG>
      <AnimatedG animatedProps={flapGroupProps}>
        <AnimatedPath animatedProps={flapFillProps} fill={colours.foilIn} />
        <AnimatedPath
          animatedProps={flapFoldProps}
          fill="none"
          stroke={colours.foilShade}
          strokeWidth={0.9}
        />
      </AnimatedG>
    </Svg>
  );
}

type CrimpProps = { x: number; direction: 1 | -1; colours: { wrapBot: string } };

function Crimp({ x, direction, colours }: CrimpProps) {
  return (
    <G>
      <Path d={crimpPath({ x, direction })} fill="url(#foil)" />
      {crimpRidges({ x, direction }).map((ridgeX) => (
        <Line
          key={ridgeX}
          x1={ridgeX}
          x2={ridgeX}
          y1={BODY_TOP - 1.5}
          y2={BODY_TOP + BODY_HEIGHT + 1.5}
          stroke={colours.wrapBot}
          strokeWidth={0.7}
          opacity={0.8}
        />
      ))}
    </G>
  );
}

const styles = StyleSheet.create({
  root: { height: BAR_HEIGHT },
  canvas: { height: BAR_HEIGHT },
});
