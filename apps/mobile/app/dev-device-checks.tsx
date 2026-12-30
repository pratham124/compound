import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useNetworkState, type NetworkState } from 'expo-network';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { crashReporting } from '../src/crashReporting/deviceCrashReporting.ts';
import type { CrashReporting } from '../src/crashReporting/resolveCrashReporting.ts';
import { crashNatively, sendTestError } from '../src/crashReporting/testReports.ts';
import { checkHealth } from '../src/deviceChecks/healthCheck.ts';
import { announce, useDeviceCheck } from '../src/deviceChecks/useDeviceCheck.ts';
import { healthKit } from '../src/health/healthKit.ts';
import { checkLocalDatabaseBackup, openLocalDatabase } from '../src/localDatabase/localDatabase.ts';
import { layout, radius, space, type, type Palette } from '../src/theme/tokens.ts';
import { useAppearance } from '../src/theme/useAppearance.ts';

const IMAGE_URL = 'https://picsum.photos/id/237/400/300';

type ImagePolicy = 'memory-disk' | 'disk';

type ImageStep =
  | { kind: 'idle' }
  | { kind: 'loading'; policy: ImagePolicy }
  | { kind: 'loaded'; policy: ImagePolicy; cacheType: string }
  | { kind: 'failed'; policy: ImagePolicy };

function describeImage(step: ImageStep) {
  switch (step.kind) {
    case 'idle':
      return 'not loaded';
    case 'loading':
      return `loading (policy ${step.policy})`;
    case 'loaded':
      return `loaded from ${step.cacheType} (policy ${step.policy})`;
    case 'failed':
      return `FAILED (policy ${step.policy})`;
    default: {
      const _exhaustive: never = step;

      return _exhaustive;
    }
  }
}

async function checkDatabase() {
  const db = await openLocalDatabase('device-check.db');

  try {
    return await describeDatabase(db);
  } finally {
    await db.closeAsync();
  }
}

async function describeDatabase(db: SQLiteDatabase) {
  await db.execAsync(
    'PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS check_rows (id INTEGER PRIMARY KEY NOT NULL); INSERT INTO check_rows DEFAULT VALUES;',
  );

  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM check_rows');

  const check = checkLocalDatabaseBackup(db);

  if (check.kind === 'unsupported') {
    return `unsupported on this platform (rows: ${row?.n})\ndatabase at ${db.databasePath}`;
  }

  const inside = check.kind === 'excluded' ? 'yes' : 'NO';

  return `database at ${db.databasePath}\ninside excluded folder: ${inside}\nrows: ${row?.n}`;
}

function describeNetwork({ isInternetReachable, type }: NetworkState) {
  const reachable =
    isInternetReachable === undefined ? 'unknown' : isInternetReachable ? 'online' : 'OFFLINE';

  return `network: ${reachable} (${type ?? 'unknown'})`;
}

function describeCrashReporting(reporting: CrashReporting) {
  if (reporting.kind === 'off') {
    return reporting.reason === 'no-dsn'
      ? 'off (this build has no Sentry DSN)'
      : "off (Sentry can't use this build's DSN or settings)";
  }

  const covers = reporting.via === 'native' ? 'native and JavaScript' : 'JavaScript only';

  return `on (${reporting.environment}, ${covers})`;
}

/**
 * Development and internal builds only: open compound://dev-device-checks to check iCloud backup exclusion and the
 * offline image cache (issue #64), and HealthKit and crash reporting (issue #91).
 */
export default function DevDeviceChecks() {
  const { palette } = useAppearance();

  const network = useNetworkState();

  const [imageStep, setImageStep] = useState<ImageStep>({ kind: 'idle' });

  const [imageRun, setImageRun] = useState(0);

  const [cacheNote, setCacheNote] = useState('');

  const database = useDeviceCheck({ name: 'database', check: checkDatabase });

  const health = useDeviceCheck({ name: 'health', check: () => checkHealth(healthKit) });

  const testError = useDeviceCheck({
    name: 'test error',
    notRun: 'not sent',
    running: 'sending',
    check: sendTestError,
  });

  function finishImage(step: ImageStep) {
    setImageStep(step);
    announce(`image: ${describeImage(step)}`);
  }

  function noteCacheCleared(cleared: boolean) {
    const note = `memory cache cleared: ${cleared}`;

    setCacheNote(note);
    announce(note);
  }

  function showImage(policy: ImagePolicy) {
    setImageStep({ kind: 'loading', policy });

    setImageRun((run) => run + 1);
  }

  return (
    <ScrollView style={{ backgroundColor: palette.bg }} contentContainerStyle={styles.content}>
      <Text style={[type.footnote, { color: palette.label }]}>{describeNetwork(network)}</Text>
      <Button
        palette={palette}
        label="Haptic tap"
        onPress={() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)}
      />

      <Button
        palette={palette}
        label="Create database and check backup"
        onPress={() => void database.run()}
      />
      <Text style={[type.footnote, { color: palette.label }]}>{database.line}</Text>

      <Button
        palette={palette}
        label="Load image (online)"
        onPress={() => showImage('memory-disk')}
      />
      <Button
        palette={palette}
        label="Clear memory cache"
        onPress={() => void Image.clearMemoryCache().then(noteCacheCleared)}
      />
      <Button
        palette={palette}
        label="Load image (cache on disk only)"
        onPress={() => showImage('disk')}
      />
      <Text
        style={[type.footnote, { color: palette.label }]}
      >{`image: ${describeImage(imageStep)}\n${cacheNote}`}</Text>
      {imageStep.kind === 'idle' ? null : (
        <Image
          key={imageRun}
          accessibilityLabel="Cache check image"
          source={{ uri: IMAGE_URL }}
          cachePolicy={imageStep.policy}
          style={styles.image}
          onLoad={(event) =>
            finishImage({ kind: 'loaded', policy: imageStep.policy, cacheType: event.cacheType })
          }
          onError={() => finishImage({ kind: 'failed', policy: imageStep.policy })}
        />
      )}

      <Button palette={palette} label="Check HealthKit" onPress={() => void health.run()} />
      <Text style={[type.footnote, { color: palette.label }]}>{health.line}</Text>

      <Text
        style={[type.footnote, { color: palette.label }]}
      >{`crash reports: ${describeCrashReporting(crashReporting)}`}</Text>
      {crashReporting.kind === 'off' ? null : (
        <>
          <Button palette={palette} label="Send test error" onPress={() => void testError.run()} />
          <Text style={[type.footnote, { color: palette.label }]}>{testError.line}</Text>
          {crashReporting.via === 'native' ? (
            <Button palette={palette} label="Crash the app (native)" onPress={crashNatively} />
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

function Button({
  palette,
  label,
  onPress,
}: {
  palette: Palette;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.button, { backgroundColor: palette.accent }]}
    >
      <Text style={[type.footnote, { color: palette.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { gap: space.lg, padding: layout.screenMargin, paddingTop: space.xxl * 4 },
  button: {
    minHeight: layout.minTouch,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.capsule,
  },
  image: { width: 200, height: 150 },
});
