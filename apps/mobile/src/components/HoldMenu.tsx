import { useEffect, useState, type RefObject } from 'react';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, Keyframe, ReduceMotion } from 'react-native-reanimated';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { layout, press, radius, shadow, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';

export type HoldAction<Id extends string> = { id: Id; title: string; destructive?: boolean };

type Rect = { x: number; y: number; width: number; height: number };

type Measurable = {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};

type HoldMenuProps<Id extends string> = {
  /** The held item; the menu opens beside it, below when there is room and above otherwise. */
  anchor: RefObject<Measurable | null>;
  visible: boolean;
  actions: readonly HoldAction<Id>[];
  onAction: (id: Id) => void;
  onDismiss: () => void;
};

const WIDTH = 230;
const ROW = 46;
const GAP = space.sm;
const ENTER_MS = 150;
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
      0: { opacity: 0, transform: [{ scale: 0.95 }] },
      100: { opacity: 1, transform: [{ scale: 1 }], easing: easeOut },
    }).duration(ENTER_MS),
    exiting: new Keyframe({
      0: { opacity: 1, transform: [{ scale: 1 }] },
      100: { opacity: 0, transform: [{ scale: 0.95 }], easing: easeOut },
    }).duration(EXIT_MS),
  };
}

/** The menu a held item opens, drawn like the iOS context menu. Tapping outside it closes it. */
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

  useEffect(() => {
    if (!visible) {
      setRect(null);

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

  const ready = visible && rect !== null;

  if (!ready) {
    return null;
  }

  const height = actions.length * ROW;

  const left = Math.min(
    screen.width - WIDTH - layout.screenMargin,
    Math.max(layout.screenMargin, rect.x + rect.width - WIDTH),
  );

  const below = rect.y + rect.height + GAP;
  const above = below + height > screen.height - layout.minTouch;
  const top = above ? Math.max(layout.screenMargin, rect.y - height - GAP) : below;
  const transformOrigin = above ? 'bottom right' : 'top right';

  return (
    <Modal transparent visible animationType="none" onRequestClose={onDismiss} statusBarTranslucent>
      <Animated.View
        entering={scrimEntering}
        exiting={scrimExiting}
        style={[StyleSheet.absoluteFill, styles.scrim]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          onPress={onDismiss}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <Animated.View
        testID="hold-menu-card"
        {...cardMotion(reduceMotion)}
        style={[styles.lift, shadow.floating, { left, top, transformOrigin }]}
      >
        <View accessibilityRole="menu" style={[styles.menu, { backgroundColor: palette.card }]}>
          {actions.map((action, index) => (
            <Pressable
              key={action.id}
              accessibilityRole="menuitem"
              accessibilityLabel={action.title}
              onPress={() => {
                onDismiss();
                onAction(action.id);
              }}
              style={({ pressed }) => [
                styles.row,
                index > 0
                  ? { borderTopColor: palette.separator, borderTopWidth: StyleSheet.hairlineWidth }
                  : null,
                pressed ? { backgroundColor: palette.bg } : null,
              ]}
            >
              <Text
                style={[
                  type.body,
                  { color: action.destructive === true ? palette.danger : palette.label },
                ]}
              >
                {action.title}
              </Text>
            </Pressable>
          ))}
        </View>
      </Animated.View>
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
  row: { minHeight: ROW, paddingHorizontal: space.lg, justifyContent: 'center' },
});
