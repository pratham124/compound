import Svg, { Path } from 'react-native-svg';

import { useAppearance } from '../theme/useAppearance.ts';

/** The quiet pencil beside a name that can be edited. */
export function PencilIcon({ size = 18 }: { size?: number }) {
  const { palette } = useAppearance();

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path
        d="M4 20h4L19 9l-4-4L4 16z"
        fill="none"
        stroke={palette.secondary}
        strokeWidth={2}
        strokeLinejoin="round"
      />
    </Svg>
  );
}
