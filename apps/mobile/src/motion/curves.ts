import { Easing } from 'react-native-reanimated';

import { press } from '../theme/tokens.ts';

export const easeOut = Easing.bezier(...press.easing);

/** Peers side by side, such as a routine's days. Critically damped iOS-style spring (ζ ≈ 1.00): fast initial launch, silky deceleration tail, zero bounce. */
export const DAY_GLIDE_SPRING = { damping: 33, stiffness: 320, mass: 0.85 } as const;

/** Something heavy moved on its own, such as a calendar page: it lifts off as gently as it lands. */
export const easeTurn = Easing.bezier(0.37, 0, 0.63, 1);
