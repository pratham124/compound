import { useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Blob } from '../components/Blob.tsx';
import { FEET_ICON, HEART_ICON, MOON_ICON, WAVE_ICON } from '../components/blobIcons.ts';
import { GroupHeading } from '../components/GroupHeading.tsx';
import { groupRow } from '../components/groupRow.ts';
import { PressScale } from '../components/PressScale.tsx';
import { SettingsRow } from '../components/SettingsRow.tsx';
import { TabScreen } from '../components/TabScreen.tsx';
import { noticeMotion } from '../motion/layoutAnimations.ts';
import { timeAgo } from '../text/timeAgo.ts';
import { layout, numberVariant, radius, space, type, type Palette } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { useNow } from '../today/useNow.ts';
import type { HealthConnection, PermissionCheck } from './useHealthConnection.ts';

type Reading = {
  label: string;
  detail: string;
  icon: string;
  tint: Extract<keyof Palette, 'healthBlob' | 'warmBlob' | 'accentSoft'>;
};

const READINGS: readonly Reading[] = [
  {
    label: 'Sleep',
    detail: 'Time asleep and in bed, with stages',
    icon: MOON_ICON,
    tint: 'healthBlob',
  },
  { label: 'Steps', detail: 'Daily totals', icon: FEET_ICON, tint: 'warmBlob' },
  { label: 'Resting heart rate', detail: 'Daily readings', icon: HEART_ICON, tint: 'healthBlob' },
  { label: 'HRV', detail: 'Daily readings', icon: WAVE_ICON, tint: 'accentSoft' },
];

function lastSync(health: HealthConnection, now: number): string {
  switch (health.kind) {
    case 'loading':
      return '';
    case 'unavailable':
      return 'iPhone only';
    case 'ready':
      return health.lastSyncedAt === null ? 'Never' : timeAgo(health.lastSyncedAt, now);
    default: {
      const _exhaustive: never = health;

      return _exhaustive;
    }
  }
}

/** Fades in the first sync when it replaces `Never` on screen, and nothing else: not opening the page, nor each later minute. */
function LastSync({ health }: { health: HealthConnection }) {
  const { palette } = useAppearance();
  const now = useNow().getTime();
  const never = health.kind === 'ready' && health.lastSyncedAt === null;
  const [saidNever, setSaidNever] = useState(never);

  if (never && !saidNever) {
    setSaidNever(true);
  }

  return (
    <Animated.Text
      key={never ? 'never' : 'synced'}
      {...(saidNever && !never ? { entering: noticeMotion().entering } : {})}
      style={[type.body, styles.factValue, { color: palette.label }]}
    >
      {lastSync(health, now)}
    </Animated.Text>
  );
}

export type AppleHealthSettingsProps = {
  health: HealthConnection;
  permissionCheck: PermissionCheck;
  onCheckPermissions: () => void;
};

/** Settings, Connections, Apple Health (`healthConn` in the mockup). */
export function AppleHealthSettings({
  health,
  permissionCheck,
  onCheckPermissions,
}: AppleHealthSettingsProps) {
  const { palette } = useAppearance();
  const { entering, exiting, layout: slide } = noticeMotion();
  const stacked = useWindowDimensions().fontScale >= layout.largerTextFrom;
  const asking = permissionCheck === 'asking';
  const card = { backgroundColor: palette.card };

  return (
    <TabScreen title="Apple Health">
      <View style={styles.sections}>
        <View
          testID="last-sync"
          accessible
          style={[styles.card, styles.fact, stacked ? styles.factStacked : null, card]}
        >
          <Text style={[type.body, { color: palette.secondary }]}>Last sync</Text>
          <LastSync health={health} />
        </View>
        <View style={styles.section}>
          <GroupHeading>Compound reads</GroupHeading>
          <View style={[styles.card, styles.group, card]}>
            {READINGS.map(({ label, detail, icon, tint }) => (
              <SettingsRow
                key={label}
                lead={<Blob tint={palette[tint]} stroke={palette.accent} iconPath={icon} />}
                label={label}
                detail={detail}
                palette={palette}
                stacked={stacked}
                trailFills={false}
              />
            ))}
          </View>
        </View>
        {health.kind === 'ready' ? (
          <View style={styles.section}>
            <Animated.View layout={slide} style={[styles.card, styles.group, card]}>
              <PressScale
                accessibilityRole="button"
                accessibilityState={{ disabled: asking, busy: asking }}
                disabled={asking}
                onPress={onCheckPermissions}
                style={groupRow}
              >
                <Text style={[type.body, styles.action, { color: palette.accent }]}>
                  {health.connected ? 'Check Health permissions' : 'Connect Apple Health'}
                </Text>
              </PressScale>
              {permissionCheck === 'failed' ? (
                <Animated.Text
                  accessibilityRole="alert"
                  entering={entering}
                  exiting={exiting}
                  style={[type.subheadline, styles.notice, { color: palette.danger }]}
                >
                  Couldn't open Health permissions. Try again.
                </Animated.Text>
              ) : null}
            </Animated.View>
            <Animated.Text
              layout={slide}
              style={[type.footnote, styles.note, { color: palette.secondary }]}
            >
              Change what Compound can read in Health: Profile → Apps → Compound.
            </Animated.Text>
          </View>
        ) : null}
      </View>
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  sections: { gap: space.lg },
  section: { gap: space.sm },
  card: { borderRadius: radius.card },
  group: { padding: space.sm, gap: layout.groupGap },
  fact: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    minHeight: layout.minTouch + space.lg,
    padding: layout.cardPadding,
  },
  factStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xxs },
  factValue: { fontWeight: '600', fontVariant: numberVariant, flexShrink: 1 },
  note: { paddingHorizontal: space.lg, paddingTop: space.xs },
  action: { fontWeight: '600' },
  notice: { paddingVertical: space.sm, paddingHorizontal: 10 },
});
