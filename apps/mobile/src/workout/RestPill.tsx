import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import {
  AccessibilityInfo,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { SheetCloseButton } from '../components/SheetCloseButton.tsx';
import { layout, numberVariant, radius, shadow, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { GLASS, Hourglass } from './Hourglass.tsx';
import { restFadeIn, restFadeOut, restRiseIn } from './loggerMotion.ts';
import { REST_LOW_MS, restClock, restSpoken, type Rest } from './rest.ts';
import { restOutline } from './restOutline.ts';
import { useRestCountdown } from './useRestCountdown.ts';
import { useWarmth } from './useWarmth.ts';

/** The pill's height beside the hourglass, at the default text size. */
const BAR_HEIGHT = 62;

/** Between the hourglass and the outline that swells around it. */
const GLASS_GAP = 7;

const SWELL = GLASS.width + GLASS_GAP * 2;

const SIDE_PADDING = space.md;

/** Room for any `0:00` at the default text size. Fraunces' digits differ in width even as tabular figures, so a centred clock would shift every second. */
const CLOCK_WIDTH = 66;

type RestPillProps = {
  rest: Rest;
  /** Passed in, because the setting loads a moment after a component mounts and the pill's own motion plays on mount. */
  reduceMotion: boolean;
  onAdjust: (byMs: number) => void;
  onEnd: () => void;
};

/** The rest timer floating over the logger. It keeps its own time, so a passing second redraws only this. */
export function RestPill({ rest, reduceMotion, onAdjust, onEnd }: RestPillProps) {
  const { fontScale, width: windowWidth } = useWindowDimensions();
  const { palette } = useAppearance();
  const [bar, setBar] = useState(BAR_HEIGHT);

  const [size, setSize] = useState({
    width: windowWidth - 2 * layout.screenMargin,
    height: GLASS.height + GLASS_GAP * 2,
  });

  const left = useRestCountdown(rest, ({ appOpen }) => {
    if (appOpen) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility('Rest over');
    }

    onEnd();
  });

  const low = left <= REST_LOW_MS;
  const warmth = useWarmth({ low, reduceMotion });

  const clockColour = useAnimatedStyle(() => ({
    color: interpolateColor(warmth.get(), [0, 1], [palette.label, palette.restLow]),
  }));

  const total = restClock(rest.durationMs);
  const clockRoom = (size.width - SWELL) / 2 - 2 * SIDE_PADDING;
  const clockWidth = Math.min((CLOCK_WIDTH * fontScale * total.length) / 4, clockRoom);

  function adjust(byMs: number) {
    // The clock is a separate element, so VoiceOver would otherwise say nothing after a tap on a bulb.
    if (left + byMs > 0) {
      AccessibilityInfo.announceForAccessibility(`${restSpoken(left + byMs)} left`);
    }

    onAdjust(byMs);
  }

  function measure({ nativeEvent }: LayoutChangeEvent) {
    const { width, height } = nativeEvent.layout;

    setSize({ width, height });
  }

  return (
    <Animated.View
      pointerEvents="box-none"
      entering={reduceMotion ? restFadeIn : restRiseIn}
      exiting={restFadeOut}
      onLayout={measure}
      style={styles.pill}
    >
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, shadow.floating]}>
        {/* The hairline is centred on the outline, so the outline sits half a point in from the edges. */}
        <Svg {...size} viewBox={`-0.5 -0.5 ${size.width} ${size.height}`} accessible={false}>
          <Path
            d={restOutline({
              width: size.width - 1,
              height: size.height - 1,
              bar: Math.min(bar, size.height) - 1,
              swell: SWELL,
              radius: radius.floating,
            })}
            fill={palette.restBg}
            stroke={palette.separator}
          />
        </Svg>
      </View>
      <View
        onLayout={({ nativeEvent }) => setBar(nativeEvent.layout.height)}
        style={[styles.side, { minHeight: BAR_HEIGHT }]}
      >
        <View
          accessible
          accessibilityRole="timer"
          accessibilityLabel={`Rest timer, ${restSpoken(left)} left of ${restSpoken(rest.durationMs)}`}
          style={{ width: clockWidth }}
        >
          <Animated.Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[type.title1, styles.number, clockColour]}
          >
            {restClock(left)}
          </Animated.Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[type.footnote, styles.number, { color: palette.secondary }]}
          >
            of {total}
          </Text>
        </View>
      </View>
      <View style={styles.glass}>
        <Hourglass
          left={left / rest.durationMs}
          low={low}
          reduceMotion={reduceMotion}
          onAdjust={adjust}
        />
      </View>
      <View style={[styles.side, { minHeight: bar }]}>
        <SheetCloseButton label="Skip rest" onPress={onEnd} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'flex-end' },
  side: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.xs,
    paddingHorizontal: SIDE_PADDING,
  },
  number: { fontVariant: numberVariant },
  glass: { padding: GLASS_GAP },
});
