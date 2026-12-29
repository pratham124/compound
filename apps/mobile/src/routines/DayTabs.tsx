import * as Haptics from 'expo-haptics';
import { useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  cubicBezier,
  useAnimatedRef,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Sortable from 'react-native-sortables';
import Svg, { Path } from 'react-native-svg';

import { GLYPH } from '../components/ClayButton.tsx';
import { HoldMenu, type HoldAction } from '../components/HoldMenu.tsx';
import { useHoldToReorder } from '../components/holdToReorder.ts';
import { PressableScale } from '../components/PressableScale.tsx';
import { DAY_GLIDE_SPRING, easeOut } from '../motion/curves.ts';
import { layout, press, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { itemEntering, itemExiting, liftSettings } from './editorMotion.ts';
import {
  MAX_DAYS,
  type Routine,
  type RoutineDay,
  type RoutineDayId,
  type RoutineEdit,
} from './routine.ts';

const tabPressTiming = { duration: press.durationMs, easing: easeOut };

const tabTiming = {
  transitionDuration: press.durationMs,
  transitionTimingFunction: cubicBezier(...press.easing),
};

const tabColorTransition = { transitionProperty: 'color' as const };
const TAB_GAP = 6;
const TAB_SCROLL_INSET = 24;

export const DAY_TAB_PILL_TEST_ID = 'day-tab-pill';

export type TabRect = { x: number; y: number; width: number; height: number };

/** True only when existing days changed relative order (a reorder), not when a day is appended or removed. */
export function didExistingOrderChange(
  previous: readonly RoutineDayId[],
  next: readonly RoutineDayId[],
): boolean {
  const nextSet = new Set(next);
  const prevSet = new Set(previous);
  const prevCommon = previous.filter((id) => nextSet.has(id));
  const nextCommon = next.filter((id) => prevSet.has(id));

  return prevCommon.some((id, index) => id !== nextCommon[index]);
}

/**
 * Computes the active tab's rect inside the Sortable.Flex row. Inside Sortable.Flex's ItemCell, each tab's
 * own `onLayout` reports `(0, 0)` because the library positions cells with transforms, so when tabs report
 * zero origins we sum measured widths + gap in `days` order; otherwise (e.g. wrapped rows) we keep `(x, y)`.
 */
export function resolveTabRect(
  days: readonly Pick<RoutineDay, 'id'>[],
  selected: RoutineDayId,
  measured: ReadonlyMap<RoutineDayId, TabRect>,
): TabRect | null {
  const selectedRect = measured.get(selected);

  if (selectedRect === undefined || selectedRect.width <= 0 || selectedRect.height <= 0) {
    return null;
  }

  const hasLayoutCoords = days.some((candidate, index) => {
    const rect = measured.get(candidate.id);

    return index > 0 && rect !== undefined && (rect.x !== 0 || rect.y !== 0);
  });

  if (hasLayoutCoords) {
    return selectedRect;
  }

  let x = 0;

  for (const candidate of days) {
    if (candidate.id === selected) {
      return { x, y: selectedRect.y, width: selectedRect.width, height: selectedRect.height };
    }

    const rect = measured.get(candidate.id);

    if (rect === undefined) {
      return null;
    }

    x += rect.width + TAB_GAP;
  }

  return null;
}

type DayAction = 'move-left' | 'move-right' | 'remove';

/** VoiceOver's list for a day; the held menu only offers Remove day, because sliding a tab moves it. */
function dayAccessibilityActions(position: number, count: number): HoldAction<DayAction>[] {
  return [
    ...(position > 0 ? [{ id: 'move-left' as const, title: 'Move left' }] : []),
    ...(position < count - 1 ? [{ id: 'move-right' as const, title: 'Move right' }] : []),
    ...dayMenu(count),
  ];
}

function dayMenu(count: number): HoldAction<'remove'>[] {
  return count > 1 ? [{ id: 'remove', title: 'Remove day', tone: 'danger' }] : [];
}

function dayEdit(dayId: RoutineDayId, position: number, action: DayAction): RoutineEdit {
  switch (action) {
    case 'move-left':
      return { kind: 'move-day', dayId, to: position - 1 };
    case 'move-right':
      return { kind: 'move-day', dayId, to: position + 1 };
    case 'remove':
      return { kind: 'remove-day', dayId };
    default: {
      const _exhaustive: never = action;

      return _exhaustive;
    }
  }
}

// Sortable.Flex reads child keys through React.Children.toArray, which prefixes explicit keys with ".$".
function dayForSortableKey(days: readonly RoutineDay[], key: string): RoutineDay | undefined {
  const dollar = key.lastIndexOf('$');
  const id = key.startsWith('.') && dollar !== -1 ? key.slice(dollar + 1) : key;

  return days.find((candidate) => candidate.id === id);
}

type DayTabsProps = {
  routine: Routine;
  selected: RoutineDayId;
  reduceMotion: boolean;
  onDay: (dayId: RoutineDayId) => void;
  onEdit: (edit: RoutineEdit) => void;
  onAddDay: () => void;
};

export function DayTabs({
  routine,
  selected,
  reduceMotion,
  onDay,
  onEdit,
  onAddDay,
}: DayTabsProps) {
  const { palette } = useAppearance();
  const strip = useAnimatedRef<Animated.ScrollView>();
  const [held, setHeld] = useState<RoutineDayId | null>(null);
  const [measured, setMeasured] = useState<ReadonlyMap<RoutineDayId, TabRect>>(() => new Map());
  const full = routine.days.length >= MAX_DAYS;

  const pillX = useSharedValue(0);
  const pillY = useSharedValue(0);
  const pillW = useSharedValue(0);
  const pillH = useSharedValue(0);
  const pillOpacity = useSharedValue(0);
  const pillReady = useRef(false);
  const lastIdsRef = useRef<RoutineDayId[]>(routine.days.map((candidate) => candidate.id));
  const lastScrolledSelectedRef = useRef<RoutineDayId>(selected);

  const reorder = useHoldToReorder({
    onMove: (key, to) => {
      const moving = dayForSortableKey(routine.days, key);

      if (moving !== undefined) {
        onEdit({ kind: 'move-day', dayId: moving.id, to });
      }
    },
    onMenu: (key) => {
      const target = dayForSortableKey(routine.days, key);

      setHeld(target !== undefined && dayMenu(routine.days.length).length > 0 ? target.id : null);
    },
  });

  const activeRect = resolveTabRect(routine.days, selected, measured);
  const pillMeasured = activeRect !== null;
  const rectX = activeRect?.x ?? null;
  const rectY = activeRect?.y ?? null;
  const rectW = activeRect?.width ?? null;
  const rectH = activeRect?.height ?? null;
  const dayIds = routine.days.map((candidate) => candidate.id);
  const orderKey = dayIds.join(',');

  useLayoutEffect(() => {
    if (rectX === null || rectY === null || rectW === null || rectH === null) {
      return;
    }

    const reordered = didExistingOrderChange(lastIdsRef.current, dayIds);

    lastIdsRef.current = dayIds;

    if (selected !== lastScrolledSelectedRef.current) {
      lastScrolledSelectedRef.current = selected;
      strip.current?.scrollTo({
        x: Math.max(0, rectX - TAB_SCROLL_INSET),
        animated: !reduceMotion,
      });
    }

    if (!pillReady.current || reduceMotion || reordered) {
      pillReady.current = true;
      pillX.set(rectX);
      pillY.set(rectY);
      pillW.set(rectW);
      pillH.set(rectH);
      pillOpacity.set(1);

      return;
    }

    pillX.set(withSpring(rectX, DAY_GLIDE_SPRING));
    pillY.set(withSpring(rectY, DAY_GLIDE_SPRING));
    pillW.set(withSpring(rectW, DAY_GLIDE_SPRING));
    pillH.set(withSpring(rectH, DAY_GLIDE_SPRING));
    pillOpacity.set(1);
  }, [
    rectX,
    rectY,
    rectW,
    rectH,
    orderKey,
    selected,
    reduceMotion,
    strip,
    pillX,
    pillY,
    pillW,
    pillH,
    pillOpacity,
  ]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: reorder.holding.get() ? 0 : pillOpacity.get(),
    width: pillW.get(),
    height: pillH.get(),
    transform: [{ translateX: pillX.get() }, { translateY: pillY.get() }],
  }));

  function recordMeasure(dayId: RoutineDayId, rect: TabRect) {
    setMeasured((current) => {
      const previous = current.get(dayId);

      if (
        previous !== undefined &&
        Math.abs(previous.x - rect.x) < 0.5 &&
        Math.abs(previous.y - rect.y) < 0.5 &&
        Math.abs(previous.width - rect.width) < 0.5 &&
        Math.abs(previous.height - rect.height) < 0.5
      ) {
        return current;
      }

      const nextMap = new Map(current);

      nextMap.set(dayId, rect);

      return nextMap;
    });
  }

  return (
    <Animated.ScrollView
      ref={strip}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.tabs, { backgroundColor: palette.card }]}
      contentContainerStyle={styles.tabsContent}
    >
      <View accessibilityRole="tablist" style={styles.tabRow}>
        <View style={styles.tabGroup}>
          <Animated.View
            pointerEvents="none"
            testID={DAY_TAB_PILL_TEST_ID}
            style={[styles.tabPill, { backgroundColor: palette.accentSoft }, pillStyle]}
          />
          <Sortable.Flex
            flexDirection="row"
            flexWrap="nowrap"
            gap={TAB_GAP}
            scrollableRef={strip}
            autoScrollDirection="horizontal"
            itemEntering={itemEntering}
            itemExiting={itemExiting}
            sortEnabled={routine.days.length > 1}
            {...liftSettings(reduceMotion)}
            {...reorder.sortable}
          >
            {routine.days.map((candidate, position) => (
              <DayTab
                key={candidate.id}
                day={candidate}
                position={position}
                count={routine.days.length}
                selected={candidate.id === selected}
                reduceMotion={reduceMotion}
                pillMeasured={pillMeasured}
                holding={reorder.holding}
                menuOpen={held === candidate.id}
                onDismissMenu={() => setHeld(null)}
                onMeasure={(rect) => recordMeasure(candidate.id, rect)}
                onDay={onDay}
                onEdit={onEdit}
              />
            ))}
          </Sortable.Flex>
        </View>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Add a day"
          accessibilityState={{ disabled: full }}
          disabled={full}
          onPress={onAddDay}
          style={styles.addTab}
        >
          <Svg width={18} height={18} viewBox="0 0 24 24" accessible={false}>
            <Path
              d={GLYPH.plus}
              fill="none"
              stroke={full ? palette.secondary : palette.accent}
              strokeWidth={2.4}
              strokeLinecap="round"
            />
          </Svg>
        </PressableScale>
      </View>
    </Animated.ScrollView>
  );
}

type DayTabProps = {
  day: RoutineDay;
  position: number;
  count: number;
  selected: boolean;
  reduceMotion: boolean;
  pillMeasured: boolean;
  holding: SharedValue<boolean>;
  menuOpen: boolean;
  onDismissMenu: () => void;
  onMeasure: (rect: TabRect) => void;
  onDay: (dayId: RoutineDayId) => void;
  onEdit: (edit: RoutineEdit) => void;
};

function DayTab({
  day,
  position,
  count,
  selected,
  reduceMotion,
  pillMeasured,
  holding,
  menuOpen,
  onDismissMenu,
  onMeasure,
  onDay,
  onEdit,
}: DayTabProps) {
  const { palette } = useAppearance();
  const pressProgress = useSharedValue(0);
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const actions = dayAccessibilityActions(position, count);
  const label = day.name.trim() || `Day ${position + 1}`;

  // Fallback fill shows before the sliding pill measures and while dragging a tab so the lifted chip keeps its tint.
  const tabStyle = useAnimatedStyle(() => {
    const progress = pressProgress.get();

    const backgroundColor =
      selected && (!pillMeasured || holding.get()) ? palette.accentSoft : 'transparent';

    if (reduceMotion) {
      return { backgroundColor, opacity: 1 - progress * (1 - press.reducedMotionOpacity) };
    }

    return { backgroundColor, transform: [{ scale: 1 - progress * (1 - press.scale) }] };
  });

  function handleLayout({ nativeEvent: { layout: box } }: LayoutChangeEvent) {
    onMeasure({ x: box.x, y: box.y, width: box.width, height: box.height });
  }

  return (
    <View ref={anchor} collapsable={false} onLayout={handleLayout}>
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected }}
        accessibilityHint="Press and hold to move or remove this day."
        accessibilityActions={actions.map(({ id, title }) => ({ name: id, label: title }))}
        onAccessibilityAction={({ nativeEvent }: AccessibilityActionEvent) => {
          const chosen = actions.find(({ id }) => id === nativeEvent.actionName);

          if (chosen !== undefined) {
            onEdit(dayEdit(day.id, position, chosen.id));
          }
        }}
        onPressIn={() => {
          pressProgress.set(withTiming(1, tabPressTiming));
        }}
        onPressOut={() => {
          pressProgress.set(withTiming(0, tabPressTiming));
        }}
        onPress={() => {
          if (!selected) {
            void Haptics.selectionAsync();
          }

          onDay(day.id);
        }}
      >
        <Animated.View style={[styles.tab, tabStyle]}>
          <Animated.Text
            numberOfLines={1}
            style={[
              type.callout,
              styles.tabLabel,
              { color: selected ? palette.accent : palette.secondary },
              tabColorTransition,
              tabTiming,
            ]}
          >
            {label}
          </Animated.Text>
        </Animated.View>
      </Pressable>
      {menuOpen ? (
        <HoldMenu
          anchor={anchor}
          visible
          actions={dayMenu(count)}
          onAction={(action) => onEdit(dayEdit(day.id, position, action))}
          onDismiss={onDismissMenu}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexGrow: 0, borderRadius: radius.capsule, marginTop: space.xxs, marginBottom: 14 },
  tabsContent: { padding: space.xs, flexGrow: 1 },
  tabRow: { flexDirection: 'row', gap: TAB_GAP, flexGrow: 1 },
  tabGroup: { position: 'relative' },
  tabPill: { position: 'absolute', top: 0, left: 0, borderRadius: radius.capsule },
  tab: {
    flexGrow: 1,
    minHeight: layout.minTouch,
    minWidth: 64,
    paddingHorizontal: 14,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: { fontWeight: '600', maxWidth: 160 },
  addTab: {
    width: layout.minTouch,
    minHeight: layout.minTouch,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
