import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { radius } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';

/** Across the calendar, so the rings and the holes under them line up at any width. */
const RINGS = Array.from({ length: 9 }, (_, index) => `${(index + 1) * 10}%` as const);

const RING_WIDTH = 5;
const RING_HEIGHT = 20;

/** How far the rings stand above the sheets. */
export const RING_RISE = 9;

const HOLE_RADIUS = 4;
const HOLE_CENTRE = 9;

/** How far each sheet of the stack shows below the one over it, and how much narrower it is on each side. */
const STACK_STEP = { down: 3, inset: 10 };

const STACK = [2, 1];

export const STACK_DEPTH = STACK_STEP.down * STACK.length;

const HIDDEN = {
  pointerEvents: 'none',
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

/** The rings the sheets turn around. They stay still, over every sheet. */
export function BindingRings() {
  const { binding } = useAppearance().palette;

  return (
    <View {...HIDDEN} style={StyleSheet.absoluteFill}>
      {RINGS.map((left) => (
        <View
          key={left}
          testID="binding-ring"
          style={[styles.ring, { left, backgroundColor: binding.ring }]}
        >
          <View style={[styles.shine, { backgroundColor: binding.shine }]} />
        </View>
      ))}
    </View>
  );
}

/** The holes in a sheet that the rings go through. One drawing, so a turning sheet carries one layer for them and not nine. */
export function PunchHoles() {
  const { binding } = useAppearance().palette;

  return (
    <View {...HIDDEN} style={styles.holes}>
      <Svg width="100%" height="100%">
        {RINGS.map((cx) => (
          <Circle key={cx} cx={cx} cy={HOLE_CENTRE} r={HOLE_RADIUS} fill={binding.hole} />
        ))}
      </Svg>
    </View>
  );
}

/** The edges of the sheets below, showing under the calendar. */
export function SheetStack() {
  const { palette } = useAppearance();

  return (
    <View {...HIDDEN} style={StyleSheet.absoluteFill}>
      {STACK.map((depth) => (
        <View
          key={depth}
          testID="stacked-sheet"
          style={[
            styles.stacked,
            {
              bottom: -depth * STACK_STEP.down,
              left: depth * STACK_STEP.inset,
              right: depth * STACK_STEP.inset,
              backgroundColor: palette.card,
              borderColor: palette.separator,
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
    top: -RING_RISE,
    width: RING_WIDTH,
    height: RING_HEIGHT,
    marginLeft: -RING_WIDTH / 2,
    borderRadius: radius.capsule,
  },
  shine: {
    position: 'absolute',
    top: 2,
    left: 1,
    width: 1.5,
    height: RING_HEIGHT - 6,
    borderRadius: radius.capsule,
  },
  holes: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: HOLE_CENTRE + HOLE_RADIUS + 1,
  },
  stacked: {
    position: 'absolute',
    height: radius.card * 2,
    borderWidth: 1,
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
  },
});
