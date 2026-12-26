import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';

import { radius, type Palette } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { PunchHoles } from './CalendarBinding.tsx';
import { SHEET_BORDER } from './MonthSheet.tsx';
import type { Month } from './pastWorkouts.ts';

/** Degrees a sheet turns through: from flat to edge-on, where it has no thickness left to see. */
const FULL_TURN = 90;

/** The turning sheet is whole up to here. Fading any sooner prints its days over the ones underneath. */
const FADES_FROM = 80;

/** The turning sheet is as dark as it gets by here. */
const DARKEST = 75;

/** The size of a sheet lying fully covered, so it rises as it's uncovered. */
const COVERED_SCALE = 0.985;

/** Any closer and the sheet's bottom edge swings well below the calendar before it rises. */
const VIEWING_DISTANCE = 2200;

/** How much sooner a sheet turns at first than at the end. */
const BEND = 0.65;

/**
 * Degrees for a turn from 0 to 1. Turned evenly, a sheet's bottom edge would do most of its moving near edge-on, so late in a
 * flip forward and early in one back. Bent like this, it does most of it half way through, both ways.
 */
function angleOf(turn: number) {
  'worklet';

  // In this form it comes to exactly 90 at 1. Multiplied out it falls just short, and the turned sheet is never quite gone.
  return FULL_TURN * (1 - (1 - turn) * (1 - BEND * turn));
}

/** The turn from 0 to 1 that gives an angle. */
export function turnTo(angle: number) {
  const least = 1 + BEND;

  return (least - Math.sqrt(least ** 2 - (4 * BEND * angle) / FULL_TURN)) / (2 * BEND);
}

/** How the sheets lie: earlier months on top, and `position` is how far through them the calendar has been flipped. */
type Pad = { position: SharedValue<number>; earliest: Month; latest: Month; height: number };

/**
 * Turns and scales a sheet around its top edge, bottom edge towards you. The perspective comes after the first move so the
 * vanishing point is on the hinge and the sheet is edge-on at 90°. Put first, as usual, it would be edge-on sooner.
 */
function hinged(angle: number, scale: number, height: number) {
  'worklet';

  return [
    { translateY: -height / 2 },
    // A sheet that is taller, at the largest text sizes, would swing into your face from the usual distance.
    { perspective: Math.max(VIEWING_DISTANCE, height * 5.5) },
    { rotateX: `${angle}deg` },
    { scale },
    { translateY: height / 2 },
  ];
}

function coveredScale(covered: number) {
  'worklet';

  return 1 - (1 - COVERED_SCALE) * covered;
}

const paper = (palette: Palette) => ({
  backgroundColor: palette.card,
  borderWidth: SHEET_BORDER,
  borderColor: palette.separator,
});

/** How far a sheet has turned, in degrees, and how much of it is still covered, 0 to 1. */
function lie(past: number, isFirst: boolean) {
  'worklet';
  // Nothing comes before the first month, so pulling back from it lifts its own sheet.
  const turned = isFirst ? Math.abs(past) : past;

  return {
    angle: angleOf(Math.min(Math.max(turned, 0), 1)),
    covered: Math.min(Math.max(-turned, 0), 1),
  };
}

type FlipSheetProps = Omit<Pad, 'latest'> & { page: Month; active: boolean; children: ReactNode };

/** One month's sheet: flat under the one being turned, or turning itself. */
export function FlipSheet({ page, position, earliest, height, active, children }: FlipSheetProps) {
  const { palette } = useAppearance();
  const { pageFlip } = palette;
  const isFirst = page === earliest;

  const sheet = useAnimatedStyle(() => {
    const { angle, covered } = lie(position.get() - page, isFirst);

    return {
      opacity:
        covered < 1 ? interpolate(angle, [FADES_FROM, FULL_TURN], [1, 0], Extrapolation.CLAMP) : 0,
      transform: hinged(angle, coveredScale(covered), height),
    };
  });

  const shade = useAnimatedStyle(() => {
    const { angle, covered } = lie(position.get() - page, isFirst);

    return {
      opacity:
        covered > 0
          ? pageFlip.castOpacity * covered
          : pageFlip.shadeOpacity * Math.min(angle / DARKEST, 1),
    };
  });

  return (
    <Animated.View
      testID={`month-sheet-${page}`}
      pointerEvents={active ? 'auto' : 'none'}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      style={[styles.sheet, sheet]}
    >
      <View style={[styles.card, paper(palette)]}>
        <PunchHoles />
        {children}
      </View>
      <Animated.View
        testID={`month-shade-${page}`}
        pointerEvents="none"
        style={[styles.card, { backgroundColor: pageFlip.shadow }, shade]}
      />
    </Animated.View>
  );
}

/** How far a swipe has lifted the first or last month's sheet, as a part of a full turn. */
function liftedAtEdge(position: number, earliest: number, latest: number) {
  'worklet';

  return Math.max(earliest - position, position - latest, 0);
}

/** The blank sheet seen under the first or last month while a swipe lifts it. */
export function PadBacking({ position, earliest, latest, height }: Pad) {
  const { palette } = useAppearance();
  const { pageFlip } = palette;

  const sheet = useAnimatedStyle(() => {
    const lifted = liftedAtEdge(position.get(), earliest, latest);

    return {
      opacity: lifted > 0 ? 1 : 0,
      transform: hinged(0, coveredScale(1 - lifted), height),
    };
  });

  const shade = useAnimatedStyle(() => ({
    opacity: pageFlip.castOpacity * (1 - liftedAtEdge(position.get(), earliest, latest)),
  }));

  return (
    <Animated.View testID="pad-backing" pointerEvents="none" style={[styles.sheet, sheet]}>
      <View style={[styles.card, paper(palette)]}>
        <PunchHoles />
      </View>
      <Animated.View style={[styles.card, { backgroundColor: pageFlip.shadow }, shade]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: { ...StyleSheet.absoluteFill, backfaceVisibility: 'hidden' },
  card: { ...StyleSheet.absoluteFill, borderRadius: radius.card },
});
