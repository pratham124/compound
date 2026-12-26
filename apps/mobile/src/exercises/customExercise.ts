import {
  CUSTOM_EXERCISE_NAME_MAX,
  CustomExerciseBody,
  Exercise,
  UuidV7,
} from '@compound/contracts';
import { z } from 'zod';

/** An exercise id like any other in a workout or a routine, made on the phone, so a set logged before it syncs already points at it. */
export const CustomExerciseId = UuidV7.pipe(Exercise.shape.id);

export const CustomExercise = CustomExerciseBody.extend({ id: CustomExerciseId });

export type CustomExercise = z.infer<typeof CustomExercise>;

/** Whether a person added this exercise. Its id was made on their phone; a bundled exercise's is its catalogue name. */
export function isCustom({ id }: Pick<Exercise, 'id'>) {
  return CustomExerciseId.safeParse(id).success;
}

/** What a screen reader says that opening an exercise's page does. A custom exercise has no instructions or pictures. */
export function openHint(exercise: Pick<Exercise, 'id'>) {
  return isCustom(exercise)
    ? 'Opens exercise details.'
    : 'Opens exercise instructions and pictures.';
}

/** Typed or pasted text as one line within the limit, cut between characters so an emoji is never halved. */
export function typedName(text: string) {
  return Array.from(text.replace(/\s/g, ' ')).slice(0, CUSTOM_EXERCISE_NAME_MAX).join('');
}

/** A custom exercise in the catalogue's shape, so every screen shows it the way it shows a bundled one. */
export function asExercise({ id, name, primaryMuscle, equipment }: CustomExercise): Exercise {
  return {
    id,
    name,
    equipment,
    primaryMuscles: [primaryMuscle],
    secondaryMuscles: [],
    instructions: [],
    images: [],
    force: null,
    level: '',
    mechanic: null,
    category: '',
  };
}
