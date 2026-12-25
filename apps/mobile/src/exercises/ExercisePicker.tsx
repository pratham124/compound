import type { Exercise } from '@compound/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SheetBar } from '../components/SheetBar.tsx';
import { SheetBackButton } from '../components/SheetCloseButton.tsx';
import { SheetDetail } from '../components/SheetDetail.tsx';
import { layout, space } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { CustomExerciseForm } from './CustomExerciseForm.tsx';
import { ExerciseList } from './ExerciseList.tsx';

type ExercisePickerProps = {
  inWorkout?: ReadonlySet<Exercise['id']>;
  inDay?: ReadonlySet<Exercise['id']>;
  onPick: (id: Exercise['id']) => void;
  onClose: () => void;
};

/** The Add exercise sheet. A new exercise added from it is picked straight away. */
export function ExercisePicker({ inWorkout, inDay, onPick, onClose }: ExercisePickerProps) {
  const { palette } = useAppearance();
  const [newName, setNewName] = useState<string | null>(null);
  const backToList = () => setNewName(null);
  const page = [styles.fill, { backgroundColor: palette.bg }];

  return (
    <SheetDetail
      onBack={backToList}
      detail={
        newName === null ? null : (
          <SafeAreaView style={page}>
            <View style={styles.bar}>
              <SheetBackButton label="Back to exercises" onPress={backToList} />
            </View>
            <CustomExerciseForm initialName={newName} onSaved={onPick} />
          </SafeAreaView>
        )
      }
    >
      <SafeAreaView style={page}>
        <SheetBar title="Add exercise" onClose={onClose} />
        <ExerciseList
          compact
          inWorkout={inWorkout}
          inDay={inDay}
          onSelect={onPick}
          onNew={setNewName}
        />
      </SafeAreaView>
    </SheetDetail>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: {
    alignItems: 'flex-start',
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
});
