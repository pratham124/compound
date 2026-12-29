# Workouts catalogue

`catalogue.ts` owns the server's exercise catalogue and stable-ID lookup. It reads the JSON exported by `@compound/exercise-catalogue`, the same source the app bundles offline, so no network request or per-person database access is needed.

The source is [yuhonas/free-exercise-db](https://github.com/yuhonas/free-exercise-db) at revision `f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5`. Its unmodified JSON, Unlicense dedication, and provenance live together in `packages/exercise-catalogue/`.

Update the shared catalogue once. `catalogue.test.ts` checks that the workouts module preserves every shared field and upstream ID. Images stay hosted at the pinned upstream revision and are cached by the phone; this module stores their relative paths only.

# Workouts and sets

`workouts`, `workout_exercises` and `workout_sets` (`migrations/0004_workouts.sql`) hold finished workouts, keyed by `user_id` first, under forced row-level security for `compound_api`. `workoutStore.ts` is the module's one data-access place: `workoutKind` describes a workout to the sync module (`../sync/`), which calls its write only for a change that has won, its `storedBody` reads a stored workout back in the upload's shape for downloads (`GET /sync/changes`), and `readWorkout` serves `GET /workouts/:id` (`routes.ts`). A write replaces the workout: it deletes the workout's exercises, their sets go by cascade, and the body's exercises and sets are inserted under the phone's ids. Routines (`routineStore.ts`) and custom exercises (`customExerciseStore.ts`) are kinds described here too, without changing the sync module.

Deleting a workout (`workoutKind.remove`) deletes its row, and its exercises and sets go by cascade. `compound_api` may delete from `workouts` since `migrations/0010_delete_workouts.sql`, and `workouts_own_rows` limits that to the person's own. That the workout was deleted is kept only in the sync module's `sync_versions.deleted`.

A workout started from a routine day keeps that day in four columns on `workouts` (`migrations/0009_workout_routine_day.sql`): the routine's and day's ids and the names they had then. They are all set or all null, with no foreign keys, because a workout can arrive before its routine and outlives a day that is removed.

A person's current routine is the one with the latest `routines.current_since` (`migrations/0008_current_routine.sql`), or their oldest routine (lowest id) while none has one. Its next day is the day after the one with the latest `finished_at` among the days still in the routine, wrapping round, or the first. The phone works both out (`currentRoutine` in `apps/mobile/src/routines/routine.ts`, `nextWorkoutDay` in `apps/mobile/src/workout/nextDay.ts`); anything here that needs them has to follow the same rule.

`custom_exercises` (`migrations/0007_custom_exercises.sql`) holds the exercises a person added themselves. A workout or routine points at one by its id in the same `exercise_id` text column that holds catalogue ids, with no foreign key, because a workout can arrive before the exercise it uses.
