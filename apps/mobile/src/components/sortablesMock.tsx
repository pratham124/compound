import { Children, isValidElement, type ReactNode } from 'react';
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
  // Real Sortable.Flex reads child keys via React.Children.toArray, which prefixes explicit keys with ".$".
  const keys = Children.toArray(props.children).flatMap((child) =>
    isValidElement(child) && child.key !== null ? [child.key] : [],
  );

  const resolveKey = (key: string, fromIndex: number) => keys[fromIndex] ?? key;

  const { onDragStart, onDragMove, onOrderChange, onDragEnd, sortEnabled } = props;
  const callbacks: SortableCallbacks = {};

  if (sortEnabled !== undefined) {
    callbacks.sortEnabled = sortEnabled;
  }

  if (onDragStart !== undefined) {
    callbacks.onDragStart = (params) =>
      onDragStart({ ...params, key: resolveKey(params.key, params.fromIndex) });
  }

  if (onDragMove !== undefined) {
    callbacks.onDragMove = (params) =>
      onDragMove({ ...params, key: resolveKey(params.key, params.fromIndex) });
  }

  if (onOrderChange !== undefined) {
    callbacks.onOrderChange = (params) =>
      onOrderChange({ ...params, key: resolveKey(params.key, params.fromIndex) });
  }

  if (onDragEnd !== undefined) {
    callbacks.onDragEnd = (params) =>
      onDragEnd({ ...params, key: resolveKey(params.key, params.fromIndex) });
  }

  rendered.flex = callbacks;

  return <View style={{ flexDirection: 'row' }}>{props.children}</View>;
}

function Handle({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export default { Grid, Flex, Handle };
