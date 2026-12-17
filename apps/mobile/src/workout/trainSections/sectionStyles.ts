import { StyleSheet } from 'react-native';

import { layout, radius, space } from '../../theme/tokens.ts';

/** Card and section metrics shared by the Train sections (`.card` and `.gh` in the mockup). */
export const sectionStyles = StyleSheet.create({
  card: { borderRadius: radius.card, padding: layout.cardPadding, gap: space.xs },
  section: { gap: space.sm, paddingTop: space.sm },
  groupHeading: { paddingHorizontal: space.xs, fontWeight: '600' },
  empty: { padding: space.sm },
});
