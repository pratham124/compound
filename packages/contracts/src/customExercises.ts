import { z } from 'zod';

export const SYNC_KIND_CUSTOM_EXERCISE = 'custom-exercise';

export const CUSTOM_EXERCISE_NAME_MAX = 60;

/** The catalogue's own muscle names, in the order the exercise list groups them: chest, back, legs, shoulders, arms, core. */
export const PRIMARY_MUSCLES = [
  'chest',
  'lats',
  'middle back',
  'lower back',
  'traps',
  'neck',
  'quadriceps',
  'hamstrings',
  'calves',
  'glutes',
  'adductors',
  'abductors',
  'shoulders',
  'biceps',
  'triceps',
  'forearms',
  'abdominals',
] as const;

/** The catalogue's own equipment names, most used first. */
export const EQUIPMENT = [
  'barbell',
  'dumbbell',
  'body only',
  'cable',
  'machine',
  'kettlebells',
  'bands',
  'e-z curl bar',
  'medicine ball',
  'exercise ball',
  'foam roll',
  'other',
] as const;

export const PrimaryMuscle = z.enum(PRIMARY_MUSCLES);

export type PrimaryMuscle = z.infer<typeof PrimaryMuscle>;

export const Equipment = z.enum(EQUIPMENT);

export type Equipment = z.infer<typeof Equipment>;

/**
 * One line of real text: no control characters (Postgres can't store NUL), no line or paragraph separators, and no half
 * of a surrogate pair, which would reach the server as a different character than the phone keeps.
 */
function isOneLineOfText(text: string) {
  return Array.from(text, (character) => character.codePointAt(0) ?? 0).every(
    (point) =>
      point >= 0x20 &&
      !(point >= 0x7f && point <= 0x9f) &&
      point !== 0x2028 &&
      point !== 0x2029 &&
      !(point >= 0xd800 && point <= 0xdfff),
  );
}

/**
 * The length is checked before trimming, so spaces can't carry a longer name past the limit. It counts code points, as
 * `char_length` does. The `custom_exercises` table accepts exactly the names this returns (0007_custom_exercises.sql).
 */
const CustomExerciseName = z
  .string()
  .max(CUSTOM_EXERCISE_NAME_MAX)
  .refine(isOneLineOfText, 'A name must be one line of text')
  .trim()
  .min(1, 'A name must not be blank');

/** An exercise a person adds because the catalogue doesn't have it. */
export const CustomExerciseBody = z.object({
  name: CustomExerciseName,
  primaryMuscle: PrimaryMuscle,
  equipment: Equipment,
});

export type CustomExerciseBody = z.infer<typeof CustomExerciseBody>;
