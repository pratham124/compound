import { useLocalSearchParams } from 'expo-router';

import { LastTimeSheet } from '../../src/workout/LastTimeSheet.tsx';
import { parseLastTimeParams } from '../../src/workout/lastTime.ts';

export default function LastTimeScreen() {
  return <LastTimeSheet target={parseLastTimeParams(useLocalSearchParams())} />;
}
