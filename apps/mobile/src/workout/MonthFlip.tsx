import * as Haptics from 'expo-haptics';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { easeOut, easeTurn } from '../motion/curves.ts';
import { FlipSheet, PadBacking, turnTo } from './FlipSheets.tsx';
import { stepMonth, type Month } from './pastWorkouts.ts';

// The flip or the fade is picked from the live Reduce Motion setting; Reanimated only reads it at launch.
const TAP_TURN = { duration: 540, easing: easeTurn, reduceMotion: ReduceMotion.Never };

/** Milliseconds for a whole turn once a sheet is already moving, and the limits for part of one or several. */
const CARRY_ON_MS = { turn: 520, shortest: 280, longest: 800 };

/**
 * How fast a carried-on turn can start, against its average speed. The top keeps a hard flick calm. Below zero the sheet is
 * still going the other way, and slows before it turns back.
 */
const START = { backwards: -6, fastest: 2 };

const reducedFade = { duration: 120, easing: easeOut, reduceMotion: ReduceMotion.Never };

export const MONTH_PAN_TEST_ID = 'month-pan';

/** Points a second. A swipe faster than this flips a month however short it was. */
const FLICK_SPEED = 500;

/** The part of the calendar's width a slow swipe has to cross to flip a month. */
const COMMIT = 0.42;

/** The most a swipe past the first or last month can lift its sheet, as a part of a full turn: 18 degrees. */
const EDGE_LIFT = turnTo(18);

/** Smaller makes the lift follow the finger more closely at first. Here it starts at 0.55 of the finger's movement. */
const EDGE_DRAG = EDGE_LIFT / 0.55;

type MonthRange = { earliest: number; latest: number };

function within(position: number, { earliest, latest }: MonthRange) {
  'worklet';

  return Math.min(Math.max(position, earliest), latest);
}

/** How far a sheet lifts for a pull past the first or last month: less and less, never reaching `EDGE_LIFT`. */
function resisted(pull: number) {
  'worklet';

  return (EDGE_LIFT * pull) / (Math.abs(pull) + EDGE_DRAG);
}

/** The pull that gives a lift, so a sheet caught while it falls back stays where it was caught. */
function pullFor(lift: number) {
  'worklet';

  return (EDGE_DRAG * lift) / Math.max(EDGE_LIFT - Math.abs(lift), 0.001);
}

type Release = MonthRange & { month: number; position: number; velocity: number };

/** The month a released swipe settles on. `velocity` is towards later months. */
function settledMonth({ month, position, velocity, ...range }: Release) {
  'worklet';

  if (Math.abs(velocity) > FLICK_SPEED) {
    return within(velocity > 0 ? Math.ceil(position) : Math.floor(position), range);
  }

  const moved = position - month;
  const months = Math.floor(Math.abs(moved) + 1 - COMMIT);

  return within(month + Math.sign(moved) * months, range);
}

/**
 * Finishes a turn that is already moving, or takes it back. The curve sets off at `velocity`, in months a second and either way,
 * because one with its own start would jerk the sheet as a finger lets go or another tap comes. It never passes `travel`.
 */
function carryOn(travel: number, velocity: number) {
  'worklet';
  const distance = Math.max(Math.abs(travel), 0.001);
  const { turn, shortest, longest } = CARRY_ON_MS;
  const duration = Math.min(Math.max(distance * turn, shortest), longest);
  const start = (velocity * Math.sign(travel) * duration) / 1000 / distance;

  return {
    duration,
    easing: Easing.bezier(
      0.3,
      0.3 * Math.min(Math.max(start, START.backwards), START.fastest),
      0.4,
      1,
    ),
    reduceMotion: ReduceMotion.Never,
  };
}

/** The first and last month that have a sheet built, from the same count as `Month`. */
type Span = { from: number; to: number };

const around = (month: number): Span => ({ from: month - 1, to: month + 1 });

type MonthFlipOptions = {
  /** The month last landed on. It only changes through `onMonth`. */
  month: Month;
  earliest: Month;
  latest: Month;
  reduceMotion: boolean;
  /** Called once a flip has landed, not when it starts. */
  onMonth: (month: Month) => void;
};

/**
 * Moves the calendar between months. A flip starts at once on sheets that are already built, and React hears about it only when
 * it lands, because building a month's sheet or re-rendering the screen part way would drop frames.
 */
export function useMonthFlip({ month, earliest, latest, reduceMotion, onMonth }: MonthFlipOptions) {
  // In months. A sheet is turned by how far this has gone past its month, so one value drives every sheet.
  const position = useSharedValue<number>(month);
  const dragFrom = useSharedValue<number>(month);
  const opacity = useSharedValue(1);
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const [width, setWidth] = useState(useWindowDimensions().width);
  const [built, setBuilt] = useState(() => around(month));
  const heading = useRef<number>(month);
  // A timed animation doesn't say how fast it is going, and a tap part way through one has to carry on from that.
  const motion = useSharedValue({ at: Number(month), ms: 0, speed: 0 });

  useAnimatedReaction(
    () => position.get(),
    (at) => {
      const before = motion.get();
      const ms = Date.now();
      const passed = ms - before.ms;

      motion.set({
        at,
        ms,
        speed: passed > 0 ? ((at - before.at) / passed) * 1000 : before.speed,
      });
    },
  );

  const landedOn = useRef<number>(month);
  // `heading` can't tell: a flip that turns back is heading for the month it left while its sheet is still in the air.
  const inFlight = useRef(false);

  /** False from the moment a sheet lifts, by a tap or a finger, until it lies flat again. */
  const hasLanded = useCallback(() => !inFlight.current, []);

  function takeOff() {
    inFlight.current = true;
  }

  function centreOn(centre: number) {
    setBuilt((span) =>
      span.from === centre - 1 && span.to === centre + 1 ? span : around(centre),
    );
  }

  /** Builds the sheets from here to a month that has none yet, keeping those still in view. */
  function buildTo(target: number, at: number) {
    setBuilt((span) =>
      target >= span.from && target <= span.to
        ? span
        : { from: Math.min(target, Math.floor(at)), to: Math.max(target, Math.ceil(at)) },
    );
  }

  function land(target: number) {
    // Another tap can turn the flip around in the moment before this runs.
    if (target !== heading.current) {
      return;
    }

    inFlight.current = false;
    centreOn(target);

    if (target !== landedOn.current) {
      landedOn.current = target;
      onMonth(stepMonth(month, target - month));
    }
  }

  function fadeTo(target: number) {
    heading.current = target;
    position.set(target);
    opacity.set(0);
    opacity.set(withTiming(1, reducedFade));
    land(target);
  }

  function landing(target: number) {
    'worklet';

    return (landed?: boolean) => {
      'worklet';

      if (landed) {
        scheduleOnRN(land, target);
      }
    };
  }

  function turnOn(target: number, velocity: number) {
    'worklet';

    position.set(withTiming(target, carryOn(target - position.get(), velocity), landing(target)));
  }

  function canStep(by: number) {
    return within(heading.current + by, { earliest, latest }) !== heading.current;
  }

  function step(by: number) {
    if (!canStep(by)) {
      return;
    }

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const target = heading.current + by;

    if (reduceMotion) {
      fadeTo(target);

      return;
    }

    const wasMoving = !hasLanded();

    heading.current = target;
    takeOff();
    buildTo(target, position.get());

    if (wasMoving) {
      scheduleOnUI(() => {
        'worklet';
        turnOn(target, motion.get().speed);
      });
    } else {
      position.set(withTiming(target, TAP_TURN, landing(target)));
    }
  }

  function release(target: number, at: number) {
    heading.current = target;
    takeOff();
    buildTo(target, at);
  }

  const pan = usePanGesture({
    testID: MONTH_PAN_TEST_ID,
    maxPointers: 1,
    activeOffsetX: [-12, 12],
    failOffsetY: [-10, 10],
    onActivate: (event) => {
      'worklet';
      cancelAnimation(position);

      if (!reduceMotion) {
        scheduleOnRN(takeOff);
      }

      const at = position.get();
      const edge = within(at, { earliest, latest });

      dragFrom.set(edge + pullFor(at - edge) + event.translationX / width);

      // Caught before it landed, so the month beyond may have no sheet yet for this swipe to turn.
      if (Math.round(at) !== month) {
        scheduleOnRN(centreOn, Math.round(at));
      }
    },
    onUpdate: (event) => {
      'worklet';

      if (reduceMotion) {
        return;
      }

      const dragged = dragFrom.get() - event.translationX / width;
      const inPad = within(dragged, { earliest, latest });
      const onSheet = within(inPad, { earliest: built.from, latest: built.to });

      position.set(onSheet === inPad ? inPad + resisted(dragged - inPad) : onSheet);
    },
    onDeactivate: (event) => {
      'worklet';

      const dragged = dragFrom.get() - event.translationX / width;
      const pull = dragged - within(dragged, { earliest, latest });

      const target = event.canceled
        ? month
        : settledMonth({ month, position: dragged, velocity: -event.velocityX, earliest, latest });

      if (target !== month) {
        scheduleOnRN(Haptics.impactAsync, Haptics.ImpactFeedbackStyle.Light);
      }

      if (reduceMotion) {
        if (target !== month) {
          scheduleOnRN(fadeTo, target);
        }

        return;
      }

      // Past an edge the sheet moves slower than the finger, so it's let go at the sheet's speed.
      const give = pull === 0 ? 1 : (EDGE_LIFT * EDGE_DRAG) / (Math.abs(pull) + EDGE_DRAG) ** 2;

      scheduleOnRN(release, target, position.get());
      turnOn(target, (-event.velocityX / width) * give);
    },
  });

  return { position, pan, built, fade, setWidth, canStep, step, hasLanded };
}

type MonthFlipProps = Omit<MonthFlipOptions, 'onMonth'> & {
  flip: ReturnType<typeof useMonthFlip>;
  height: number;
  children: (month: Month) => ReactNode;
};

/**
 * Months as sheets hinged along their top edge, earlier ones on top. Going forward swings the sheet up to its rings to show
 * the next month; going back swings the earlier month down onto this one. Under Reduce Motion the month changes in place with a fade.
 */
export function MonthFlip({
  flip: { position, pan, built, fade, setWidth },
  month,
  earliest,
  latest,
  height,
  reduceMotion,
  children,
}: MonthFlipProps) {
  const from = Math.max(built.from, earliest);
  const to = Math.min(built.to, latest);

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        testID="month-flip"
        onLayout={({ nativeEvent }) => {
          // Swipes are divided by this.
          if (nativeEvent.layout.width > 0) {
            setWidth(nativeEvent.layout.width);
          }
        }}
        // Only the fade may have an opacity here: iOS draws a see-through group off screen, sheets and all, on every frame.
        style={[{ height }, reduceMotion ? fade : null]}
      >
        <PadBacking position={position} earliest={earliest} latest={latest} height={height} />
        {/* Latest first, because each sheet is drawn over the ones before it and earlier months lie on top. */}
        {Array.from({ length: to - from + 1 }, (_, index) => {
          const page = stepMonth(month, to - index - month);

          return (
            <FlipSheet
              key={page}
              page={page}
              position={position}
              earliest={earliest}
              height={height}
              active={page === month}
            >
              {children(page)}
            </FlipSheet>
          );
        })}
      </Animated.View>
    </GestureDetector>
  );
}
