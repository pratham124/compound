// Written by hand to match migrations/0004_workouts.sql, 0006_routines.sql and 0007_custom_exercises.sql. A migration that changes a column changes this file in the same commit.

import type { Equipment, PrimaryMuscle } from '@compound/contracts';

export type WorkoutsTable = {
  user_id: string;
  id: string;
  started_at: Date;
  finished_at: Date;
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
