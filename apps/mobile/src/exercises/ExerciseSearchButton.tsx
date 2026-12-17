import { useRouter } from 'expo-router';
import Svg, { Circle, Path } from 'react-native-svg';

import { GlassIconButton } from '../components/GlassIconButton.tsx';
import { layout, press } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';

export function ExerciseSearchButton() {
  const router = useRouter();
  const { palette } = useAppearance();

  return (
    <GlassIconButton
      label="Search exercises"
      diameter={layout.headerButton}
      depth="lift"
      glyphPress={press.glyph.search}
      onPress={() => router.push('/exercises')}
      glyph={
        <Svg width={24} height={24} viewBox="0 0 24 24" accessible={false}>
          <Circle
            cx={10.5}
            cy={10.5}
            r={6.5}
            fill="none"
            stroke={palette.label}
            strokeWidth={1.8}
          />
          <Path d="m16 16 4 4" stroke={palette.label} strokeWidth={1.8} strokeLinecap="round" />
        </Svg>
      }
    />
  );
}
