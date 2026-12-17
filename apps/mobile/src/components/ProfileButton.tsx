import { useRouter } from 'expo-router';
import { StyleSheet, Text } from 'react-native';

import { useSignedInSession } from '../auth/useSignedInSession.ts';
import { initialsOf } from '../profile/initials.ts';
import { layout, press, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { GlassIconButton } from './GlassIconButton.tsx';
import { PersonGlyph } from './PersonGlyph.tsx';

const GLYPH_SIZE = 24;
const INITIALS_SIZE = 20;
const GLYPH_STROKE = 1.8;

export function ProfileButton() {
  const { palette } = useAppearance();
  const router = useRouter();
  const { session } = useSignedInSession();
  const initials = initialsOf(session?.user.name ?? '');

  return (
    <GlassIconButton
      label="Settings"
      diameter={layout.headerButton}
      depth="lift"
      glyphPress={press.glyph.profile}
      onPress={() => router.push('/settings')}
      glyph={
        initials === '' ? (
          <PersonGlyph size={GLYPH_SIZE} color={palette.label} strokeWidth={GLYPH_STROKE} />
        ) : (
          <Text
            maxFontSizeMultiplier={1.2}
            style={[type.body, styles.initials, { color: palette.label }]}
          >
            {initials}
          </Text>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  initials: { fontSize: INITIALS_SIZE, lineHeight: INITIALS_SIZE + 4, fontWeight: '600' },
});
