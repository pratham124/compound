// Written by hand to match migrations/0004_workouts.sql, 0006_routines.sql, 0007_custom_exercises.sql, 0008_current_routine.sql and 0009_workout_routine_day.sql. A migration that changes a column changes this file in the same commit.

import type { Equipment, PrimaryMuscle } from '@compound/contracts';

export type WorkoutsTable = {
  user_id: string;
  id: string;
  started_at: Date;
  finished_at: Date;
  /** The routine day it was started from, named as it was then. All four are null for an empty workout. */
  routine_id: string | null;
  routine_day_id: string | null;
  routine_name: string | null;
  routine_day_name: string | null;
};

export type WorkoutExercisesTable = {
  user_id: string;
  workout_id: string;
  id: string;
  position: number;
  exercise_id: string;
};

export type WorkoutSetsTable = {
  user_id: string;
  workout_exercise_id: string;
  id: string;
  position: number;
  reps: number;
  /** Numeric, so Postgres returns it as a string. Null is bodyweight. */
  weight: number | string | null;
  unit: 'kg' | 'lb';
};

export type RoutinesTable = {
  user_id: string;
  id: string;
  name: string;
  /** The person's current routine is the one with the latest; with none set, their oldest routine. */
  current_since: Date | null;
};

export type RoutineDaysTable = {
  user_id: string;
  routine_id: string;
  id: string;
  position: number;
  name: string;
};

export type RoutineDayExercisesTable = {
  user_id: string;
  routine_day_id: string;
  id: string;
  position: number;
  exercise_id: string;
  target_sets: number;
  target_reps: number;
};

export type CustomExercisesTable = {
  user_id: string;
  id: string;
  name: string;
  primary_muscle: PrimaryMuscle;
  equipment: Equipment;
};

export type WorkoutsDatabase = {
  workouts: WorkoutsTable;
  workout_exercises: WorkoutExercisesTable;
  workout_sets: WorkoutSetsTable;
  routines: RoutinesTable;
  routine_days: RoutineDaysTable;
  routine_day_exercises: RoutineDayExercisesTable;
  custom_exercises: CustomExercisesTable;
};
