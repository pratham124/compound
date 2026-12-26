import { ExerciseCatalogue, type Exercise } from '@compound/contracts';

import bundled from '@compound/exercise-catalogue/catalogue.json';

import { asExercise, type CustomExercise } from './customExercise.ts';

export const muscleGroups = ['All', 'Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core'] as const;

export type MuscleGroup = (typeof muscleGroups)[number];

const muscles: Record<MuscleGroup, readonly string[]> = {
  All: [],
  Chest: ['chest'],
  Back: ['lats', 'middle back', 'lower back', 'traps', 'neck'],
  Legs: ['quadriceps', 'hamstrings', 'calves', 'glutes', 'adductors', 'abductors'],
  Shoulders: ['shoulders'],
  Arms: ['biceps', 'triceps', 'forearms'],
  Core: ['abdominals'],
};

const nameOrder = new Intl.Collator('en');
const byName = (a: Exercise, b: Exercise) => nameOrder.compare(a.name, b.name);

function catalogueOf(exercises: readonly Exercise[]) {
  const searchable = exercises.map((exercise) => ({ exercise, name: exercise.name.toLowerCase() }));
  const byId = new Map(exercises.map((exercise) => [exercise.id.toString(), exercise]));
  const find = (id: string) => byId.get(id);

  return {
    exercises,
    find,
    /** For a row that must show something: a custom exercise from another phone may not have downloaded yet. */
    nameOf: (id: string) => find(id)?.name ?? 'Exercise unavailable',
    /** Done with the body's own weight, so a set with no weight typed is still a real set: one with weight is added weight. */
    isBodyOnly: (id: string) => find(id)?.equipment === 'body only',
    /** Whether an exercise other than `id` has this name, ignoring case and the spaces around it. */
    hasOtherNamed({ id, name }: { id: string; name: string }) {
      const wanted = name.trim().toLowerCase();

      return searchable.some((entry) => entry.name === wanted && entry.exercise.id !== id);
    },
    search({ query, muscle }: { query: string; muscle: MuscleGroup }) {
      const name = query.trim().toLowerCase();

      return searchable.flatMap(({ exercise, name: exerciseName }) =>
        exerciseName.includes(name) &&
        (muscle === 'All' ||
          exercise.primaryMuscles.some((value) => muscles[muscle].includes(value)))
          ? [exercise]
          : [],
      );
    },
  };
}

export type Catalogue = ReturnType<typeof catalogueOf>;

/** Only the exercises the app ships with. Screens read `useCatalogue()` instead, which adds the person's own. */
export const bundledCatalogue = catalogueOf(ExerciseCatalogue.parse(bundled).sort(byName));

export function withCustomExercises(custom: readonly CustomExercise[]): Catalogue {
  return custom.length === 0
    ? bundledCatalogue
    : catalogueOf([...bundledCatalogue.exercises, ...custom.map(asExercise)].sort(byName));
}

/** A muscle's or piece of equipment's name as shown, or what to show for an exercise with no equipment. */
export function displayLabel(label: string | null) {
  return label === null ? 'No equipment listed' : label.charAt(0).toUpperCase() + label.slice(1);
}
