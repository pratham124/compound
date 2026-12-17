import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { layout, numberVariant, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';

/** A row's title with its target, `3 × 10`, in the display font beside it; at larger text sizes the target drops under the title. */
export function TargetRowText({
  title,
  sets,
  reps,
}: {
  title: string;
  sets: number;
  reps: number;
}) {
  const { palette } = useAppearance();
  const stacked = useWindowDimensions().fontScale >= layout.largerTextFrom;

  const name = (
    <Text numberOfLines={2} style={[type.body, styles.title, { color: palette.label }]}>
      {title}
    </Text>
  );

  const target = (
    <Text
      style={[type.headline, styles.target, { color: palette.label }]}
    >{`${sets} × ${reps}`}</Text>
  );

  if (stacked) {
    return (
      <View style={styles.text}>
        {name}
        {target}
      </View>
    );
  }

  return (
    <>
      <View style={styles.text}>{name}</View>
      {target}
    </>
  );
}

export const plural = (count: number, word: string) =>
  `${count} ${count === 1 ? word : `${word}s`}`;

const styles = StyleSheet.create({
  text: { flex: 1, minWidth: 0, gap: space.xxs },
  title: { fontWeight: '600' },
  target: { fontVariant: numberVariant },
});
