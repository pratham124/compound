import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Chip } from '../components/Chip.tsx';
import { layout, space } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { AppleHealthSettings } from './AppleHealthSettings.tsx';
import { ConnectionsGroup } from './ConnectionsGroup.tsx';
import type { HealthConnection, PermissionCheck } from './useHealthConnection.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

type Fixture = { label: string; health: HealthConnection; permissionCheck: PermissionCheck };

const FIXTURES: readonly [Fixture, ...Fixture[]] = [
  {
    label: 'Demo',
    health: { kind: 'ready', connected: true, lastSyncedAt: Date.now() - 8 * MINUTE_MS },
    permissionCheck: 'idle',
  },
  {
    label: 'Worst',
    health: { kind: 'ready', connected: true, lastSyncedAt: Date.now() - 1234 * DAY_MS },
    permissionCheck: 'failed',
  },
  {
    label: 'Not connected',
    health: { kind: 'ready', connected: false, lastSyncedAt: null },
    permissionCheck: 'idle',
  },
  {
    label: 'Asking',
    health: { kind: 'ready', connected: false, lastSyncedAt: null },
    permissionCheck: 'asking',
  },
  { label: 'Loading', health: { kind: 'loading' }, permissionCheck: 'idle' },
  { label: 'Android', health: { kind: 'unavailable' }, permissionCheck: 'idle' },
];

/** Dev only: open compound://dev-fixtures?fixture=health to see Settings' Connections group and the Apple Health screen in each state. */
export function HealthFixtures() {
  const { palette } = useAppearance();
  const [index, setIndex] = useState(1);
  const { health, permissionCheck } = FIXTURES[index] ?? FIXTURES[0];

  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      <View style={styles.top}>
        <View style={styles.chips}>
          {FIXTURES.map(({ label }, position) => (
            <Chip
              key={label}
              label={label}
              selected={position === index}
              onPress={() => setIndex(position)}
            />
          ))}
        </View>
        <ConnectionsGroup health={health} onOpenHealth={() => {}} />
      </View>
      <AppleHealthSettings
        health={health}
        permissionCheck={permissionCheck}
        onCheckPermissions={() => {}}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { gap: space.lg, paddingTop: space.xxl * 3, paddingHorizontal: layout.screenMargin },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
