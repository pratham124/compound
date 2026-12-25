import {
  CustomExerciseBody,
  EQUIPMENT,
  PRIMARY_MUSCLES,
  type Equipment,
  type Exercise,
  type PrimaryMuscle,
} from '@compound/contracts';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { LayoutAnimationConfig } from 'react-native-reanimated';

import { Chip } from '../components/Chip.tsx';
import { ClayButton } from '../components/ClayButton.tsx';
import { uuidv7 } from '../localDatabase/uuidv7.ts';
import { noticeMotion, slideLayout } from '../motion/layoutAnimations.ts';
import { layout, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { displayLabel } from './catalogue.ts';
import { CustomExerciseId, typedName } from './customExercise.ts';
import { useCatalogue, useCustomExercises } from './CustomExercisesProvider.tsx';

function ChoiceGroup<Choice extends string>({
  title,
  choices,
  chosen,
  onChoose,
}: {
  title: string;
  choices: readonly Choice[];
  chosen: Choice | null;
  onChoose: (choice: Choice) => void;
}) {
  const { palette } = useAppearance();

  return (
    <View accessibilityLabel={title} style={styles.field}>
      <Text
        accessibilityRole="header"
        style={[type.subheadline, styles.label, { color: palette.secondary }]}
      >
        {title}
      </Text>
      <View style={styles.chips}>
        {choices.map((choice) => (
          <View key={choice} style={styles.choice}>
            <Chip
              label={displayLabel(choice)}
              selected={choice === chosen}
              onPress={() => onChoose(choice)}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

type CustomExerciseFormProps = {
  /** What was being searched for, so it needn't be typed twice. */
  initialName: string;
  onSaved: (id: Exercise['id']) => void;
};

export function CustomExerciseForm({ initialName, onSaved }: CustomExerciseFormProps) {
  const { palette } = useAppearance();
  const { save } = useCustomExercises();
  const [id] = useState(() => CustomExerciseId.parse(uuidv7()));
  const [name, setName] = useState(() => typedName(initialName));
  const [primaryMuscle, setPrimaryMuscle] = useState<PrimaryMuscle | null>(null);
  const [equipment, setEquipment] = useState<Equipment | null>(null);
  const [status, setStatus] = useState<'editing' | 'saving' | 'failed'>('editing');
  const submitting = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const body = CustomExerciseBody.safeParse({ name, primaryMuscle, equipment });
  const taken = useCatalogue().hasOtherNamed({ id, name });
  const exercise = body.success && !taken ? { id, ...body.data } : null;

  const notice = taken
    ? 'There’s already an exercise with that name.'
    : status === 'failed'
      ? 'Could not save the exercise. Try again.'
      : null;

  function changing<Value>(change: (value: Value) => void) {
    return (value: Value) => {
      change(value);
      setStatus((current) => (current === 'failed' ? 'editing' : current));
    };
  }

  async function submit() {
    if (exercise === null || submitting.current) {
      return;
    }

    submitting.current = true;
    setStatus('saving');

    const saved = await save(exercise);

    // The person went back while it was saving, so moving on now would leave whatever screen they are on.
    if (!mounted.current) {
      return;
    }

    if (saved) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSaved(id);

      return;
    }

    submitting.current = false;
    setStatus('failed');
  }

  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.fill}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        <Text accessibilityRole="header" style={[type.largeTitle, { color: palette.label }]}>
          New exercise
        </Text>
        <View style={styles.field}>
          <Text style={[type.subheadline, styles.label, { color: palette.secondary }]}>Name</Text>
          <TextInput
            accessibilityLabel="Exercise name"
            value={name}
            autoFocus={initialName === ''}
            autoCapitalize="sentences"
            returnKeyType="done"
            onChangeText={changing((text: string) => setName(typedName(text)))}
            style={[
              type.body,
              styles.name,
              { backgroundColor: palette.card, color: palette.label },
            ]}
          />
        </View>
        <ChoiceGroup
          title="Primary muscle"
          choices={PRIMARY_MUSCLES}
          chosen={primaryMuscle}
          onChoose={changing(setPrimaryMuscle)}
        />
        <ChoiceGroup
          title="Equipment"
          choices={EQUIPMENT}
          chosen={equipment}
          onChoose={changing(setEquipment)}
        />
      </ScrollView>
      <View style={styles.foot}>
        <LayoutAnimationConfig skipEntering>
          {notice === null ? null : (
            <Animated.Text
              {...noticeMotion()}
              accessibilityRole="alert"
              style={[type.subheadline, { color: palette.danger }]}
            >
              {notice}
            </Animated.Text>
          )}
          <Animated.View layout={slideLayout}>
            <ClayButton
              fit="block"
              label="Save exercise"
              busy={status === 'saving'}
              disabled={exercise === null}
              onPress={() => void submit()}
            />
          </Animated.View>
        </LayoutAnimationConfig>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    gap: space.xl,
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.sm,
    paddingBottom: space.xxl,
  },
  field: { gap: space.sm },
  label: { fontWeight: '600' },
  name: {
    minHeight: layout.buttonHeight,
    borderRadius: radius.field,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  // At the largest text sizes "Medicine ball" is wider than the screen, so its label wraps inside the chip.
  choice: { maxWidth: '100%' },
  foot: {
    gap: space.sm,
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
});
