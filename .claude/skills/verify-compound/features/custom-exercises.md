# Custom exercises

An exercise Pratham adds because the bundled list doesn't have it: a name (up to 60 characters), a primary muscle and equipment.

## Sub-features

- `custom-exercises-add` saves the exercise to the phone's own database (`custom_exercises` in `compound.db`) with no connection. Save exercise stays disabled until there is a name, a muscle and equipment.
- `custom-exercises-list` shows it in every exercise list, in name order among the bundled ones, found by name search and by its muscle's filter.
- `custom-exercises-log` picks a new exercise straight away when it is added from the logger's Add exercise sheet, from the [past workout editor](./past-workouts.md)'s or from a routine day's, closing the sheet. In the past workout editor its first set starts ticked, and the exercise itself is kept even if the workout's changes are discarded. While browsing, saving opens the new exercise's own page, and Back returns to the list.
- `custom-exercises-records` treats one with Body only equipment like a bundled body-only exercise: a set with no weight counts toward most reps and Best yet.
- `custom-exercises-name` prefills the name with whatever was typed into the search, takes at most 60 characters, and refuses a name another exercise already has (bundled or their own), ignoring case and surrounding spaces. That check is on the phone only: two offline phones can each add the same name, and both sync.
- `custom-exercises-sync` uploads the exercise like a workout, under the id the phone gave it, and downloads it to a fresh install before workouts and routines. A set logged before the exercise synced keeps pointing at it.

## How to get to it (user POV)

- **From the logger:** Train, Start workout, Add exercise, then Add your own exercise under the muscle filters.
- **From a past workout:** the pencil on a workout in the calendar, Add exercise, then Add your own exercise.
- **From a routine day:** Add an exercise (or Swap), then Add your own exercise. The form slides in over the list inside the same sheet; the round back button returns to the list as it was.
- **While browsing:** Train, Search exercises, Add your own exercise. The form is a pushed page (`/exercises/new`) with the native back button, and the chat button is hidden on it.

## Driving it with Maestro (`flows/custom-exercises.yaml`)

Use Launch and Doctor from `../SKILL.md`, then run:

```bash
bash .claude/skills/verify-compound/scripts/run-flow.sh custom-exercises
```

`run-flow.sh custom-exercises` removes the API reverse (`adb reverse --remove tcp:3000`) and disables Wi-Fi and mobile data for `PHASE=offline`, restores both and waits for the server to hold both custom exercises and the logged set (`$EVIDENCE_DIR/custom-exercises-server.txt`), then runs `PHASE=fixtures` and `PHASE=fixtures-large-text` (`font_scale 2.0`) and restores the font scale on exit. `apps/mobile/src/exercises/customExercises.test.tsx` also drives steps 1 to 4 and 6 on Jest/SQLite, and `customExerciseSync.test.ts` and `customExerciseIsolation.test.ts` in `apps/server/src/workouts/` cover the server's side of step 7.

### Handles

| Control | Label |
|---|---|
| Form heading | `New exercise` |
| Open the form | `Add your own exercise` |
| Shown instead when the phone's database couldn't be read | `Could not open your own exercises. Retry` |
| Empty search result | `No matching exercises` |
| Name field | `Exercise name` |
| Muscle group heading / choices | `Primary muscle`: `Chest`, `Lats`, `Middle back`, `Lower back`, `Traps`, `Neck`, `Quadriceps`, `Hamstrings`, `Calves`, `Glutes`, `Adductors`, `Abductors`, `Shoulders`, `Biceps`, `Triceps`, `Forearms`, `Abdominals` |
| Equipment group heading / choices | `Equipment`: `Barbell`, `Dumbbell`, `Body only`, `Cable`, `Machine`, `Kettlebells`, `Bands`, `E-z curl bar`, `Medicine ball`, `Exercise ball`, `Foam roll`, `Other` |
| Save | `Save exercise` |
| Back, inside a sheet / Close sheet | `Back to exercises` / `Close` |
| Save failed | alert `Could not save the exercise. Try again.` |
| Name taken | alert `There’s already an exercise with that name.`, with `Save exercise` disabled |

`Chest` and `Shoulders` are also muscle filters on the list behind the form inside a sheet, so scope those two to the form.

### Steps

1. Turn the network off. Tap Train, Start workout, Add exercise. Type `landmine twist` and confirm `No matching exercises`.
2. Tap `Add your own exercise`. Confirm `Exercise name` holds `landmine twist` and `Save exercise` is disabled. Tap `Abdominals`, then `Barbell`, then `Save exercise`.
3. Confirm the sheet closes and the workout has a `landmine twist` card with Set 1. Enter `10` in `Set 1 reps` and tick `Set 1 done` so the set uploads in step 7. Tap Add exercise again, search `landmine`, confirm `landmine twist, Barbell, in workout`, and close the sheet (`Close`).
4. Finish the workout. From Train, tap Search exercises, then `Add your own exercise`. Save another exercise and confirm its page shows its name, muscle and equipment, with no How to do it section (a bundled exercise without instructions, such as Iron Cross, still says `No instructions listed.`). Tap Back and find it by name.
5. Force-close and reopen the app, still offline. Confirm both exercises are still in the list.
6. In the form, type `BARBELL squat`. Confirm the name-taken alert and that `Save exercise` is disabled.
7. Turn the network on and return to the app. In the worktree's database, confirm one `custom_exercises` row per exercise and that `workout_exercises.exercise_id` for the logged set equals the first one's `id`:

   ```sql
   select c.name, c.primary_muscle, c.equipment, count(e.id) as logged
     from custom_exercises c left join workout_exercises e on e.user_id = c.user_id and e.exercise_id = c.id::text
    group by c.user_id, c.id;
   ```

8. Dev fixtures: open `compound://dev-fixtures?fixture=exercises&exerciseData=<state>` for `Own worst` (its row and page), `New empty`, `New worst`, `New taken` and `List failed`, at normal and largest text size. The `New` states are signed out, so nothing is stored: in `New empty` or `New worst`, fill the form in and tap Save exercise to see the save-failed alert (`New taken` keeps Save disabled until the name changes).

## Gotchas

- The server needs migration `0007_custom_exercises.sql` before a phone uploads one. An older server answers `unknown-kind`, and the phone doesn't try that exercise again until its app version changes.
- Going back while a save is still running keeps the exercise but doesn't pick it or open its page.
- An exercise that hasn't downloaded to this phone yet shows as `Exercise unavailable` on routine days, workout cards, records and past workouts, with no id shown, and can't be opened. Its sets can still be logged.
- Changing the name, muscle or equipment clears the save-failed alert.
- On workout cards, routine day pages and the routine editor's cards, a screen reader says a custom exercise `Opens exercise details.` A bundled one still says it opens instructions.
- **iPhone only:** the search keyboard closing as the form opens after a search, the selection tick when a different muscle, equipment or list filter is picked (none on the one already picked), the success haptic on saving (and whether it blurs into the button's own press haptic as a double buzz), Save exercise sliding as an alert appears (it must not jump up and slide back), how the form feels, the keyboard over the muscle and equipment choices, Save exercise sitting above the keyboard inside the sheet, the slide-in (250 ms) and the quicker slide back (200 ms), the largest text size, dark mode, VoiceOver and the back-swipe.
