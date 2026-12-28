import { useCallback } from 'react';
import { AccessibilityInfo, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import type Animated from 'react-native-reanimated';
import type { AnimatedRef } from 'react-native-reanimated';
import Sortable from 'react-native-sortables';
import Svg, { Path } from 'react-native-svg';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { useHoldToReorder } from '../components/holdToReorder.ts';
import { layout, radius, space } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { DayRow } from './DayRow.tsx';
import { liftSettings } from './editorMotion.ts';
import type { RoutineDay, RoutineDayId } from './routine.ts';

const MOVES = [
  { name: 'move-up', label: 'Move up', by: -1 },
  { name: 'move-down', label: 'Move down', by: 1 },
] as const;

const dayKey = (day: RoutineDay) => day.id;

type SortableDaysProps = {
  days: RoutineDay[];
  nextDayId: RoutineDayId | null;
  /** The page's own scroll view, which scrolls by itself while a day is dragged near its edges. */
  scroll: AnimatedRef<Animated.ScrollView>;
  onOpenDay: (day: RoutineDay) => void;
  onMoveDay: (dayId: RoutineDayId, to: number) => void;
};

/** A routine's days with a handle each to drag them into order. Every drop is saved, so there's nothing to confirm. */
export function SortableDays({ days, nextDayId, scroll, onOpenDay, onMoveDay }: SortableDaysProps) {
  const { palette } = useAppearance();
  const reduceMotion = useReduceMotion();
  const count = days.length;

  const { sortable, holding } = useHoldToReorder({
    onMove: (key, to) => {
      const moving = days.find((day) => day.id === key);

      if (moving !== undefined) {
        onMoveDay(moving.id, to);
      }
    },
    onMenu: () => {},
  });

  const renderItem = useCallback(
    ({ item, index }: { item: RoutineDay; index: number }) => (
      <SortableDay
        day={item}
        next={item.id === nextDayId}
        position={index}
        count={count}
        onOpen={() => {
          // A second finger on another row would leave the page in the middle of a drag.
          if (!holding.get()) {
            onOpenDay(item);
          }
        }}
        onMove={onMoveDay}
      />
    ),
    [nextDayId, count, holding, onOpenDay, onMoveDay],
  );

  return (
    <View style={[styles.card, { backgroundColor: palette.card }]}>
      <Sortable.Grid
        data={days}
        keyExtractor={dayKey}
        columns={1}
        rowGap={space.xxs}
        customHandle
        scrollableRef={scroll}
        overDrag="vertical"
        {...liftSettings(reduceMotion)}
        // The handle is only for dragging, so it lifts on touch instead of waiting out a hold.
        dragActivationDelay={0}
        {...sortable}
        renderItem={renderItem}
      />
    </View>
  );
}

type SortableDayProps = {
  day: RoutineDay;
  next: boolean;
  position: number;
  count: number;
  onOpen: () => void;
  onMove: (dayId: RoutineDayId, to: number) => void;
};

function SortableDay({ day, next, position, count, onOpen, onMove }: SortableDayProps) {
  const { palette } = useAppearance();

  // VoiceOver can't drag, so it moves a day one place at a time.
  const moves = MOVES.filter(({ by }) => position + by >= 0 && position + by < count);

  function handleAction({ nativeEvent }: AccessibilityActionEvent) {
    const move = moves.find(({ name }) => name === nativeEvent.actionName);

    if (move !== undefined) {
      const to = position + move.by;

      onMove(day.id, to);
      AccessibilityInfo.announceForAccessibility(`${day.name}, day ${to + 1} of ${count}`);
    }
  }

  return (
    <View style={[styles.row, { backgroundColor: palette.card }]}>
      <Sortable.Handle>
        <View testID="day-handle" style={styles.handle}>
          <Svg width={22} height={22} viewBox="0 0 24 24" accessible={false}>
            <Path
              d="M5 9.5h14M5 14.5h14"
              stroke={palette.secondary}
              strokeWidth={2}
              strokeLinecap="round"
            />
          </Svg>
        </View>
      </Sortable.Handle>
      <View style={styles.open}>
        <DayRow
          day={day}
          next={next}
          afterHandle
          accessibilityActions={moves.map(({ name, label }) => ({ name, label }))}
          onAccessibilityAction={handleAction}
          onPress={onOpen}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, padding: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.row },
  handle: {
    width: layout.minTouch,
    minHeight: layout.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  open: { flex: 1 },
});
