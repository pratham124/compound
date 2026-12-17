import type { ReactNode } from 'react';
import { View } from 'react-native';

type DragStart = { key: string; fromIndex: number };

type DragMove = DragStart & {
  touchData: { id: number; x: number; y: number; absoluteX: number; absoluteY: number };
};

type DragEnd = DragStart & { toIndex: number };

type OrderChange = { key: string; fromIndex: number; toIndex: number };

export type SortableCallbacks = {
  onDragStart?: (params: DragStart) => void;
  onDragMove?: (params: DragMove) => void;
  onOrderChange?: (params: OrderChange) => void;
  onDragEnd?: (params: DragEnd) => void;
  sortEnabled?: boolean;
};

type Rendered = { grid: SortableCallbacks | null; flex: SortableCallbacks | null };

const rendered: Rendered = { grid: null, flex: null };

/**
 * Jest stand-in for `react-native-sortables` (mapped in `jest.config.js`). Its drag runs on Gesture Handler and
 * Reanimated, which only exist as mocks under Jest, so items render plainly and the callbacks the screen passed are
 * kept for a test to play a drag through `sortableCallbacks`.
 */
export function sortableCallbacks(which: keyof Rendered) {
  const callbacks = rendered[which];

  if (
    callbacks?.onDragStart === undefined ||
    callbacks.onDragMove === undefined ||
    callbacks.onDragEnd === undefined
  ) {
    throw new Error(`no ${which} with drag callbacks rendered`);
  }

  return {
    onDragStart: callbacks.onDragStart,
    onDragMove: callbacks.onDragMove,
    onOrderChange: callbacks.onOrderChange,
    onDragEnd: callbacks.onDragEnd,
    sortEnabled: callbacks.sortEnabled ?? true,
  };
}

type GridProps<I> = SortableCallbacks & {
  data: I[];
  keyExtractor: (item: I) => string;
  renderItem: (info: { item: I; index: number }) => ReactNode;
};

function Grid<I>(props: GridProps<I>) {
  if (props.sortEnabled !== false) {
    rendered.grid = props;
  }

  return (
    <View>
      {props.data.map((item, index) => (
        <View key={props.keyExtractor(item)}>{props.renderItem({ item, index })}</View>
      ))}
    </View>
  );
}

function Flex(props: SortableCallbacks & { children: ReactNode }) {
  rendered.flex = props;

  return <View style={{ flexDirection: 'row' }}>{props.children}</View>;
}

function Handle({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export default { Grid, Flex, Handle };
