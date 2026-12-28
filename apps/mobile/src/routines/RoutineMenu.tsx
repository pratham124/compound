import { useRef, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { HoldMenu, type HoldAction } from '../components/HoldMenu.tsx';
import { layout } from '../theme/tokens.ts';

export type RoutineAction = 'set-active' | 'edit';

function menuActions(active: boolean): HoldAction<RoutineAction>[] {
  return [
    active
      ? { id: 'set-active', title: 'Active routine', icon: 'check', disabled: true }
      : { id: 'set-active', title: 'Set as active routine', icon: 'check', tone: 'accent' },
    { id: 'edit', title: 'Edit routine', startsGroup: true },
  ];
}

type RoutineMenuProps = {
  active: boolean;
  visible: boolean;
  /** Where the header ends, in this screen. */
  top: number;
  onAction: (action: RoutineAction) => void;
  onDismiss: () => void;
};

/** What a routine page's options button opens, under the button. */
export function RoutineMenu({ active, visible, top, onAction, onDismiss }: RoutineMenuProps) {
  const corner = useRef<ComponentRef<typeof View>>(null);

  return (
    <>
      {/* Stands in for the button, because a view inside a native header isn't measured where it's drawn. */}
      <View
        ref={corner}
        collapsable={false}
        pointerEvents="none"
        style={[styles.corner, { top }]}
      />
      <HoldMenu
        anchor={corner}
        visible={visible}
        actions={menuActions(active)}
        onAction={onAction}
        onDismiss={onDismiss}
      />
    </>
  );
}

const styles = StyleSheet.create({
  corner: { position: 'absolute', right: layout.screenMargin, width: 1, height: 1 },
});
