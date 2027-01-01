import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Blob } from '../components/Blob.tsx';
import { HEART_ICON } from '../components/blobIcons.ts';
import { GroupHeading } from '../components/GroupHeading.tsx';
import { Chevron } from '../components/LinkRow.tsx';
import { PressableScale } from '../components/PressableScale.tsx';
import { SettingsRow } from '../components/SettingsRow.tsx';
import { timeAgo } from '../text/timeAgo.ts';
import { layout, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { useNow } from '../today/useNow.ts';
import type { HealthConnection } from './useHealthConnection.ts';

function summary(health: HealthConnection, now: number): string | null {
  switch (health.kind) {
    case 'loading':
      return null;
    case 'unavailable':
      return 'iPhone only';
    case 'ready':
      if (!health.connected) {
        return 'Not connected';
      }

      return health.lastSyncedAt === null
        ? 'Not synced yet'
        : `Synced ${timeAgo(health.lastSyncedAt, now)}`;
    default: {
      const _exhaustive: never = health;

      return _exhaustive;
    }
  }
}

/** Settings' Connections: where Compound's data comes from, each row opening its own page. */
export function ConnectionsGroup({
  health,
  onOpenHealth,
}: {
  health: HealthConnection;
  onOpenHealth: () => void;
}) {
  const { palette } = useAppearance();
  const stacked = useWindowDimensions().fontScale >= layout.largerTextFrom;
  const synced = summary(health, useNow().getTime());

  return (
    <View style={styles.section}>
      <GroupHeading>Connections</GroupHeading>
      <View style={[styles.group, { backgroundColor: palette.card }]}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Apple Health"
          accessibilityValue={synced === null ? undefined : { text: synced }}
          onPress={onOpenHealth}
        >
          <View style={styles.row}>
            <View style={styles.fill}>
              <SettingsRow
                lead={
                  <Blob tint={palette.healthBlob} stroke={palette.accent} iconPath={HEART_ICON} />
                }
                label="Apple Health"
                palette={palette}
                stacked={stacked}
                trailFills
              >
                <Text
                  style={[
                    type.subheadline,
                    { color: palette.secondary, textAlign: stacked ? 'left' : 'right' },
                  ]}
                >
                  {synced}
                </Text>
              </SettingsRow>
            </View>
            <Chevron />
          </View>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  group: { borderRadius: radius.card, padding: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: 10 },
  fill: { flex: 1 },
});
