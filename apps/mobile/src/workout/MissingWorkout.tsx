import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { chrome } from '../components/editorChrome.ts';
import { SheetCloseButton } from '../components/SheetCloseButton.tsx';
import { layout, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';

/** In place of the editor while its workout is read, or when this phone doesn't have it. */
export function MissingWorkout({ loading, onClose }: { loading: boolean; onClose: () => void }) {
  const { palette } = useAppearance();

  return (
    <SafeAreaView style={[chrome.fill, { backgroundColor: palette.bg }]}>
      <View style={chrome.topBar}>
        <SheetCloseButton onPress={onClose} />
      </View>
      {loading ? null : (
        <View style={styles.missing}>
          <Text accessibilityRole="header" style={[type.title2, { color: palette.label }]}>
            Could not open this workout
          </Text>
          <Text style={[type.body, { color: palette.secondary }]}>It may have been deleted.</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  missing: { flex: 1, justifyContent: 'center', gap: space.md, padding: layout.screenMargin },
});
