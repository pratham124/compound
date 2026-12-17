import * as Haptics from 'expo-haptics';
import { useCallback, useRef } from 'react';
import { useSharedValue } from 'react-native-reanimated';
import type { DragMoveParams, DragStartParams, OrderChangeParams } from 'react-native-sortables';
import { scheduleOnRN } from 'react-native-worklets';

type DragEndParams = Pick<DragStartParams, 'key' | 'fromIndex'> & { toIndex: number };

/** How far the finger travels after a lift before the hold counts as a drag instead of a request for the menu. */
export const DRAG_SLOP = 8;
const DRAG_SLOP_SQ = DRAG_SLOP * DRAG_SLOP;

export type DropOutcome = { kind: 'move'; to: number } | { kind: 'menu' } | { kind: 'none' };

/** A drop that changed the order moves the item; a lift the finger never dragged opens its menu; a drag back to the start does nothing. */
export function dropOutcome({
  fromIndex,
  toIndex,
  dragged,
}: {
  fromIndex: number;
  toIndex: number;
  dragged: boolean;
}): DropOutcome {
  if (fromIndex !== toIndex) {
    return { kind: 'move', to: toIndex };
  }

  return dragged ? { kind: 'none' } : { kind: 'menu' };
}

type HoldToReorder = {
  onMove: (key: string, to: number) => void;
  onMenu: (key: string) => void;
  onDragActiveChange?: (active: boolean) => void;
};

/**
 * The sortable callbacks for "hold to lift, slide to reorder, let go without sliding for the menu",
 * like the iOS Home Screen: selection haptics on lift and slot swaps, and a light tap on a drop that moved something.
 */
export function useHoldToReorder({ onMove, onMenu, onDragActiveChange }: HoldToReorder) {
  const start = useSharedValue<{ x: number; y: number } | null>(null);
  const dragged = useSharedValue(false);
  const holding = useSharedValue(false);
  const suppressNextPressRef = useRef(false);

  const clearTapSuppression = useCallback(() => {
    suppressNextPressRef.current = false;
  }, []);

  const canTap = useCallback(() => {
    if (holding.get()) {
      return false;
    }

    if (suppressNextPressRef.current) {
      suppressNextPressRef.current = false;

      return false;
    }

    return true;
  }, [holding]);

  return {
    sortable: {
      onDragStart: () => {
        'worklet';

        start.set(null);
        dragged.set(false);
        holding.set(true);
        scheduleOnRN(Haptics.selectionAsync);

        if (onDragActiveChange !== undefined) {
          scheduleOnRN(onDragActiveChange, true);
        }
      },
      onDragMove: ({ touchData }: DragMoveParams) => {
        'worklet';

        const origin = start.get();

        if (origin === null) {
          start.set({ x: touchData.absoluteX, y: touchData.absoluteY });
        } else {
          const dx = touchData.absoluteX - origin.x;
          const dy = touchData.absoluteY - origin.y;

          if (dx * dx + dy * dy > DRAG_SLOP_SQ) {
            dragged.set(true);
          }
        }
      },
      onOrderChange: (_params: OrderChangeParams) => {
        'worklet';

        scheduleOnRN(Haptics.selectionAsync);
      },
      onDragEnd: ({ key, fromIndex, toIndex }: DragEndParams) => {
        holding.set(false);
        onDragActiveChange?.(false);
        suppressNextPressRef.current = true;
        const outcome = dropOutcome({ fromIndex, toIndex, dragged: dragged.get() });

        switch (outcome.kind) {
          case 'move':
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onMove(key, outcome.to);
            break;
          case 'menu':
            onMenu(key);
            break;
          case 'none':
            break;
          default: {
            const _exhaustive: never = outcome;

            return _exhaustive;
          }
        }
      },
    },
    holding,
    clearTapSuppression,
    canTap,
  };
}
