import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { ROW_INSET, RowCard } from '../components/LinkRow.tsx';
import { SheetCloseButton } from '../components/SheetCloseButton.tsx';
import { useCatalogue } from '../exercises/CustomExercisesProvider.tsx';
import { layout, numberVariant, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { lastTimeButton, lastTimeSet, lastTimeSummary, type LastTimeTarget } from './lastTime.ts';

type LastTimeSheetProps = {
  target: LastTimeTarget | null;
};

/** Every set from last time for one exercise, as the content of the native `train/last-time` sheet. */
export function LastTimeSheet({ target }: LastTimeSheetProps) {
  const { palette } = useAppearance();
  const router = useRouter();
  const catalogue = useCatalogue();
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

  // ScrollView must be the sole root child of this formSheet screen (without stickyHeaderIndices, whose native
  // wrapper breaks horizontal header flex under Fabric) so react-native-screens sizes it cleanly.
  return (
    <ScrollView
      style={[styles.sheet, { backgroundColor: palette.bg }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[type.title2, { color: palette.label }]}>
            {lastTimeButton(lastTime).text}
          </Text>
          <Text style={[type.subheadline, { color: palette.secondary }]}>
            {catalogue.nameOf(exerciseId)}
          </Text>
        </View>
        <SheetCloseButton onPress={close} />
      </View>
      <Text style={[type.footnote, styles.summary, { color: palette.secondary }]}>
        {lastTimeSummary(lastTime, unit)}
      </Text>
      <RowCard>
        {lastTime.sets.map((set, index) => {
          const shownSet = lastTimeSet(set, unit);

          return (
            <View
              key={`${set.id}-${index}`}
              accessible
              accessibilityLabel={`Set ${index + 1}, ${shownSet.spoken}`}
              style={[styles.row, large ? styles.rowStacked : null]}
            >
              <View
                style={[
                  styles.setBadge,
                  large ? styles.setBadgeLarge : null,
                  { backgroundColor: palette.accentSoft },
                ]}
              >
                <Text
                  maxFontSizeMultiplier={1.5}
                  style={[type.footnote, styles.setNumber, { color: palette.accent }]}
                >
                  {index + 1}
                </Text>
              </View>
              <Text
                style={[
                  type.headline,
                  styles.setValue,
                  large ? styles.setValueStacked : null,
                  { color: palette.label },
                ]}
              >
                {shownSet.text}
              </Text>
            </View>
          );
        })}
      </RowCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  content: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.xl,
    paddingBottom: space.xxl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: space.sm,
    minHeight: layout.minTouch,
  },
  heading: { flex: 1, minWidth: 0, gap: space.xxs },
  summary: { marginTop: space.md, marginBottom: space.sm, fontVariant: numberVariant },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    gap: space.md,
    paddingHorizontal: ROW_INSET,
    paddingVertical: 10,
  },
  rowStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xs },
  setBadge: {
    minWidth: 28,
    minHeight: 28,
    paddingHorizontal: space.xs,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setBadgeLarge: { minWidth: 44, minHeight: 34 },
  setNumber: { fontWeight: '700', fontVariant: numberVariant },
  setValue: { flexShrink: 1, textAlign: 'right', fontVariant: numberVariant },
  setValueStacked: { textAlign: 'left' },
});
