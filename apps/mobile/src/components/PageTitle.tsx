import { StyleSheet, Text, View } from 'react-native';

import { space, titleFit, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';

/** The large title of a pushed page with one grey line under it (`pageH` in the mockup). */
export function PageTitle({ title, subtitle }: { title: string; subtitle: string }) {
  const { palette } = useAppearance();

  return (
    <View style={styles.heading}>
      <Text
        accessibilityRole="header"
        adjustsFontSizeToFit
        minimumFontScale={titleFit.minimumFontScale}
        numberOfLines={2}
        style={[type.largeTitle, { color: palette.label }]}
      >
        {title}
      </Text>
      <Text style={[type.subheadline, { color: palette.secondary }]}>{subtitle}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { gap: space.xxs, marginBottom: space.xs },
});
