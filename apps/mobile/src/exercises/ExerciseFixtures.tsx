import { Exercise } from '@compound/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { z } from 'zod';

import { PressableScale } from '../components/PressableScale.tsx';
import { layout, radius, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { bundledCatalogue } from './catalogue.ts';
import { asExercise, CustomExercise } from './customExercise.ts';
import { CustomExerciseForm } from './CustomExerciseForm.tsx';
import { AccountCustomExercises } from './CustomExercisesProvider.tsx';
import { CustomExerciseStoreContext } from './CustomExerciseStoreContext.ts';
import { ExerciseDetail } from './ExerciseDetail.tsx';
import { ExerciseList, ExerciseRow } from './ExerciseList.tsx';

const worst = Exercise.parse({
  id: 'fixture-long-name',
  name: 'Single-arm landmine press with rotation (half kneeling)',
  equipment: 'Adjustable cable machine with independent pulley attachments',
  primaryMuscles: ['shoulders', 'abdominals', 'middle back'],
  secondaryMuscles: [],
  instructions: [
    'Begin in a half-kneeling position with your left knee on a comfortable pad, keeping your hips square and your ribs stacked above your pelvis throughout the movement.',
    'Press smoothly while rotating through your upper back, then return slowly to the starting position. Keep your breathing steady and avoid leaning away from the weight.',
  ],
  images: ['not-an-exercise/0.jpg'],
  category: 'strength',
  force: 'push',
  level: 'intermediate',
  mechanic: 'compound',
});

const missing = Exercise.parse({
  ...worst,
  id: 'fixture-missing',
  name: '体幹の安定性 🏋️',
  equipment: null,
  primaryMuscles: [],
  instructions: [],
  images: [],
});

const demo = bundledCatalogue.find('Incline_Dumbbell_Press') ?? worst;

const ownWorst = asExercise(
  CustomExercise.parse({
    id: '01930000-0000-7000-8000-000000000001',
    name: 'Einarmiges Landmine-Drücken mit Rotation (halbkniend) links',
    primaryMuscle: 'middle back',
    equipment: 'medicine ball',
  }),
);

const DETAILS = { Demo: demo, Worst: worst, Missing: missing, 'Own worst': ownWorst } as const;

/** What the New exercise form opens with. Signed out, so Save always shows its failure and nothing is stored. */
const FORMS = {
  'New empty': '',
  'New worst': ownWorst.name,
  'New taken': 'Lying Close-Grip Barbell Triceps Extension Behind The Head',
} as const;

const Selection = z
  .enum([
    'Demo',
    'Worst',
    'Missing',
    'Own worst',
    'New empty',
    'New worst',
    'New taken',
    'List failed',
  ])
  .catch('Worst');

type Selection = z.infer<typeof Selection>;

async function unreadableStore(): Promise<never> {
  throw new Error('The database could not be opened');
}

function Fixture({ selected }: { selected: Selection }) {
  const { palette } = useAppearance();

  switch (selected) {
    case 'New empty':
    case 'New worst':
    case 'New taken':
      return (
        <AccountCustomExercises key={selected} userId={null}>
          <CustomExerciseForm initialName={FORMS[selected]} onSaved={() => {}} />
        </AccountCustomExercises>
      );
    case 'List failed':
      return (
        <CustomExerciseStoreContext value={unreadableStore}>
          <AccountCustomExercises key={selected} userId="fixture">
            <ExerciseList compact onSelect={() => {}} onNew={() => {}} />
          </AccountCustomExercises>
        </CustomExerciseStoreContext>
      );
    case 'Demo':
    case 'Worst':
    case 'Missing':
    case 'Own worst': {
      const exercise = DETAILS[selected];

      return (
        <>
          <View style={styles.row}>
            <ExerciseRow
              id={exercise.id}
              name={exercise.name}
              equipment={exercise.equipment}
              palette={palette}
              onSelect={() => {}}
            />
          </View>
          <ExerciseDetail key={selected} exercise={exercise} />
        </>
      );
    }

    default: {
      const _exhaustive: never = selected;

      return _exhaustive;
    }
  }
}

export function ExerciseFixtures() {
  const { palette } = useAppearance();
  const router = useRouter();
  const { exerciseData } = useLocalSearchParams<{ exerciseData?: string }>();
  const selected = Selection.parse(exerciseData);

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <ScrollView horizontal style={styles.controls} contentContainerStyle={styles.controlContent}>
        {Selection.unwrap().options.map((label) => (
          <PressableScale
            key={label}
            accessibilityRole="button"
            accessibilityLabel={`Exercises ${label}`}
            accessibilityState={{ selected: selected === label }}
            onPress={() => router.setParams({ exerciseData: label })}
            style={[
              styles.chip,
              { backgroundColor: selected === label ? palette.accent : palette.card },
            ]}
          >
            <Text
              style={[
                type.footnote,
                { color: selected === label ? palette.onAccent : palette.label },
              ]}
            >
              {label}
            </Text>
          </PressableScale>
        ))}
      </ScrollView>
      <Fixture selected={selected} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingTop: space.xxl * 3 },
  controls: { flexGrow: 0, flexShrink: 0 },
  controlContent: { gap: space.sm, paddingHorizontal: layout.screenMargin },
  chip: {
    minHeight: layout.minTouch,
    paddingHorizontal: space.lg,
    justifyContent: 'center',
    borderRadius: radius.capsule,
  },
  row: { padding: layout.screenMargin },
});
