import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import {
  AccessibilityInfo,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, Keyframe, ReduceMotion } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { layout, press, radius, shadow, space, type, type Palette } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { GLYPH } from './ClayButton.tsx';

export type HoldAction<Id extends string> = {
  id: Id;
  title: string;
  tone?: 'accent' | 'danger';
  /** Drawn at the end of the row. */
  icon?: 'check';
  /** Shown but can't be chosen, such as a state that already holds. */
  disabled?: boolean;
  /** Sets it apart from the actions above it. */
  startsGroup?: boolean;
};

type Rect = { x: number; y: number; width: number; height: number };

type Measurable = {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};

type HoldMenuProps<Id extends string> = {
  /** What the menu opens beside, such as the held item: below it when there is room and above otherwise. */
  anchor: RefObject<Measurable | null>;
  visible: boolean;
  actions: readonly HoldAction<Id>[];
  onAction: (id: Id) => void;
  onDismiss: () => void;
};

const WIDTH = 250;
const ROW = 46;
const GROUP_GAP = 6;
const GAP = space.sm;
const FROM_SCALE = 0.92;
const ENTER_MS = 180;
const EXIT_MS = 120;
const easeOut = Easing.bezier(...press.easing);

const scrimEntering = FadeIn.duration(ENTER_MS).easing(easeOut).reduceMotion(ReduceMotion.Never);
const scrimExiting = FadeOut.duration(EXIT_MS).easing(easeOut).reduceMotion(ReduceMotion.Never);

function cardMotion(reduceMotion: boolean) {
  if (reduceMotion) {
    return { entering: scrimEntering, exiting: scrimExiting };
  }

  return {
    entering: new Keyframe({
      0: { opacity: 0, transform: [{ scale: FROM_SCALE }] },
      100: { opacity: 1, transform: [{ scale: 1 }], easing: easeOut },
    }).duration(ENTER_MS),
    exiting: new Keyframe({
      0: { opacity: 1, transform: [{ scale: 1 }] },
      100: { opacity: 0, transform: [{ scale: FROM_SCALE }], easing: easeOut },
    }).duration(EXIT_MS),
  };
}

function titleColour({ disabled, tone }: HoldAction<string>, palette: Palette) {
  if (disabled === true) {
    return palette.secondary;
  }

  return tone === undefined ? palette.label : palette[tone];
}

/** The menu a held item or a header's options button opens, drawn like the iOS context menu. Tapping outside it closes it. */
export function HoldMenu<Id extends string>({
  anchor,
  visible,
  actions,
  onAction,
  onDismiss,
}: HoldMenuProps<Id>) {
  const { palette } = useAppearance();
  const reduceMotion = useReduceMotion();
  const screen = useWindowDimensions();
  const [rect, setRect] = useState<Rect | null>(null);
  const [leaving, setLeaving] = useState(false);
  const firstRow = useRef<ComponentRef<typeof View>>(null);

  useEffect(() => {
    if (!visible) {
      setRect(null);
      setLeaving(false);

      return;
    }

    let active = true;
    const node = anchor.current;

    if (node === null) {
      return;
    }

    node.measureInWindow((x, y, width, height) => {
      if (active) {
        setRect({ x, y, width, height });
      }
    });

    return () => {
      active = false;
    };
  }, [anchor, visible]);

  // The window has to outlast the card, or there is nothing left to draw it leaving.
  useEffect(() => {
    if (!leaving) {
      return;
    }

    const left = setTimeout(onDismiss, EXIT_MS);

    return () => clearTimeout(left);
  }, [leaving, onDismiss]);

  const ready = visible && rect !== null;

  if (!ready) {
    return null;
  }

  const groups = actions.filter((action) => action.startsGroup === true).length;
  const height = actions.length * ROW + groups * GROUP_GAP;

  const left = Math.min(
    screen.width - WIDTH - layout.screenMargin,
    Math.max(layout.screenMargin, rect.x + rect.width - WIDTH),
  );

  const below = rect.y + rect.height + GAP;
  const above = below + height > screen.height - layout.minTouch;
  const top = above ? Math.max(layout.screenMargin, rect.y - height - GAP) : below;
  const transformOrigin = above ? 'bottom right' : 'top right';
  const leave = () => setLeaving(true);

  function focusFirstRow() {
    if (firstRow.current !== null) {
      AccessibilityInfo.sendAccessibilityEvent(firstRow.current, 'focus');
    }
  }

  return (
    <Modal
      testID="hold-menu"
      transparent
      visible
      animationType="none"
      onShow={focusFirstRow}
      onRequestClose={leave}
      statusBarTranslucent
    >
      {leaving ? null : (
        <Animated.View
          entering={scrimEntering}
          exiting={scrimExiting}
          style={[StyleSheet.absoluteFill, styles.scrim]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close menu"
            onPress={leave}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
      {leaving ? null : (
        <Animated.View
          testID="hold-menu-card"
          {...cardMotion(reduceMotion)}
          onAccessibilityEscape={leave}
          style={[styles.lift, shadow.floating, { left, top, transformOrigin }]}
        >
          <View accessibilityRole="menu" style={[styles.menu, { backgroundColor: palette.card }]}>
            {actions.map((action, index) => {
              const colour = titleColour(action, palette);

              return (
                <View key={action.id}>
                  {action.startsGroup === true ? (
                    <View style={[styles.group, { backgroundColor: palette.bg }]} />
                  ) : null}
                  <Pressable
                    ref={index === 0 ? firstRow : null}
                    accessibilityRole="menuitem"
                    accessibilityLabel={action.title}
                    accessibilityState={{ disabled: action.disabled === true }}
                    disabled={action.disabled === true}
                    // Closes at once, with no exit: iOS won't open the next screen while this window is still up.
                    onPress={() => {
                      onDismiss();
                      onAction(action.id);
                    }}
                    style={({ pressed }) => [
                      styles.row,
                      index > 0 && action.startsGroup !== true
                        ? {
                            borderTopColor: palette.separator,
                            borderTopWidth: StyleSheet.hairlineWidth,
                          }
                        : null,
                      pressed ? { backgroundColor: palette.bg } : null,
                    ]}
                  >
                    <Text style={[type.body, styles.title, { color: colour }]}>{action.title}</Text>
                    {action.icon === undefined ? null : (
                      <Svg width={20} height={20} viewBox="0 0 24 24" accessible={false}>
                        <Path
                          d={GLYPH[action.icon]}
                          fill="none"
                          stroke={colour}
                          strokeWidth={2.4}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </Svg>
                    )}
                  </Pressable>
                </View>
              );
            })}
          </View>
        </Animated.View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: 'rgba(0,0,0,0.18)' },
  lift: {
    position: 'absolute',
    width: WIDTH,
    borderRadius: radius.field,
    elevation: 8,
    boxShadow: '0 10px 24px rgba(0,0,0,0.14)',
  },
  menu: { borderRadius: radius.field, overflow: 'hidden' },
  group: { height: GROUP_GAP },
  row: {
    minHeight: ROW,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  title: { flex: 1 },
});
