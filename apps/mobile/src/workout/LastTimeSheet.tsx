import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { SheetCloseButton } from '../components/SheetCloseButton.tsx';
import { findExercise } from '../exercises/catalogue.ts';
import { layout, numberVariant, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { lastTimeButton, lastTimeSet, type LastTimeTarget } from './lastTime.ts';

type LastTimeSheetProps = {
  target: LastTimeTarget | null;
};

/** Every set from last time for one exercise, as the content of the native `train/last-time` sheet. */
export function LastTimeSheet({ target }: LastTimeSheetProps) {
  const { palette } = useAppearance();
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const large = fontScale >= layout.largerTextFrom;

  function close() {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/train');
    }
  }

  // A link that doesn't carry the numbers has nothing to list.
  useEffect(() => {
    if (target === null) {
      close();
    }
  }, [target]);

  if (target === null) {
    return null;
  }

  const { exerciseId, unit, lastTime } = target;

  return (
    <View style={[styles.sheet, { backgroundColor: palette.bg }]}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[type.headline, { color: palette.label }]}>{lastTimeButton(lastTime).text}</Text>
          <Text style={[type.footnote, { color: palette.secondary }]}>{findExercise(exerciseId)?.name ?? 'Exercise unavailable'}</Text>
        </View>
        <SheetCloseButton onPress={close} />
      </View>
      <ScrollView contentContainerStyle={styles.rows}>
        {lastTime.sets.map((set, index) => {
          const shownSet = lastTimeSet(set, unit);

          return (
            <View
              key={`${set.id}-${index}`}
              accessible
              accessibilityLabel={`Set ${index + 1}, ${shownSet.spoken}`}
              style={[styles.row, index > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.separator } : null]}
            >
              <Text style={[type.body, styles.setNumber, large ? styles.setNumberLarge : null, { color: palette.secondary }]}>{index + 1}</Text>
              <Text style={[type.body, styles.setValue, { color: palette.label }]}>{shownSet.text}</Text>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, paddingHorizontal: layout.screenMargin, paddingTop: space.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: layout.minTouch, paddingBottom: space.sm },
  heading: { flex: 1 },
  rows: { paddingBottom: space.xxl },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: layout.minTouch, gap: space.md },
  setNumber: { width: 30, fontWeight: '600', fontVariant: numberVariant },
  setNumberLarge: { width: 44 },
  setValue: { flex: 1, fontVariant: numberVariant },
});
