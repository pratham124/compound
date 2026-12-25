import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CustomExerciseForm } from '../../src/exercises/CustomExerciseForm.tsx';
import { useAppearance } from '../../src/theme/useAppearance.ts';

export default function NewExerciseScreen() {
  // A link that repeats the parameter (?name=a&name=b) gives an array.
  const { name } = useLocalSearchParams<{ name?: string | string[] }>();
  const initialName = Array.isArray(name) ? name[0] : name;
  const router = useRouter();
  const { palette } = useAppearance();

  return (
    <SafeAreaView
      edges={['left', 'right', 'bottom']}
      style={{ flex: 1, backgroundColor: palette.bg }}
    >
      <CustomExerciseForm
        initialName={initialName ?? ''}
        onSaved={(id) => router.replace({ pathname: '/exercises/[id]', params: { id } })}
      />
    </SafeAreaView>
  );
}
