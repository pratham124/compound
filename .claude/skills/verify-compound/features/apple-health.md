# Apple Health sync and its connection screen

Compound copies sleep, steps, resting heart rate and HRV from Apple Health to the server, in the background, for the person who connected it. Settings has a `Connections` group whose `Apple Health` row opens a page saying when sync last ran and what is read. HealthKit exists only on the iPhone, so Android shows the screens and nothing syncs there.

## Sub-features

- `health-settings-row` is the row under `Connections` on Settings. It reads `Synced 8 min ago`, `Not synced yet` or `Not connected`, and `iPhone only` on Android.
- `health-screen` shows `Last sync` (`Never` before the account's first, on any phone), `Compound reads` with four rows (Sleep, Steps, Resting heart rate, HRV; Workouts joins in #95), one button, and the line `Change what Compound can read in Health: Profile → Apps → Compound.` The button says `Connect Apple Health` until this person is connected, then `Check Health permissions`. Android has neither the button nor the line, and neither shows while the page is loading.
- `health-connect` is a tap on `Connect Apple Health` by someone this phone doesn't sync to yet. An alert, `Sync Apple Health to this account?`, names the account, with `Cancel` and `Sync`. If the phone syncs to someone else, it also says that will stop. `Sync` shows Apple's permission sheet the first time, then imports the last 90 days. `Cancel` changes nothing.
- `health-check-permissions` is a tap on `Check Health permissions`, once connected. It opens the Health app, because iOS shows the sheet again only when Compound asks for something new.
- `health-background-sync` reads every type whenever Apple Health changes any of them, including with the app closed, and uploads what is new. A wake while the phone is locked reads nothing, and the next unlocked one catches up.
- `health-upload-retry` sends an upload that failed (no connection, a timeout or a 5xx) again by itself while the app is open and online, after 5 s, 15 s, 1 min, then every 5 min. Reconnecting sends it at once, and so does returning to the app or a change in Apple Health while online. While the phone is offline nothing is sent, but new Apple Health data is still read and queued. Going offline partway through several uploads stops before the next one, and the rest go on reconnecting. A failure on the phone itself, such as a full disk, is retried after the same delays. A 401 or a locked phone waits for the next wake instead. Nothing on screen says an upload is waiting; `Last sync` moves on once it arrives.
- `health-steps` sends hourly totals for whole UTC days, from the first whole day of the import. A walk that began before that midnight and ran past it counts in hour 0, for the part after midnight. Deleting a walk sends the corrected totals of each day it covered.
- `health-permissions-failed` shows `Couldn't open Health permissions. Try again.` under the button.

## How to get to it (user POV)

- Signed in, tap `Settings` on the Today tab, then `Apple Health` under `Connections`. Back returns to Settings.
- Every state: `compound://dev-fixtures?fixture=health`, with the chips `Demo`, `Worst`, `Not connected`, `Asking`, `Loading` and `Android`.

## Driving it with Maestro

No flow yet; the milestone-end sweep adds `flows/apple-health.yaml`. Handles, all by accessibility label or visible text:

- **Settings row.** On Settings, the button's label is always `Apple Health`. The status is its accessibility value and is also visible text, `iPhone only` on Android.
- **Screen.** Tap the row. Confirm the header `Apple Health`, the text `Last sync, iPhone only` (one accessibility element), `Compound reads` and the four rows. Confirm `Connect Apple Health` and `Check Health permissions` are absent and the chat button isn't shown.
- **Fixtures.** Open `compound://dev-fixtures?fixture=health` and tap each chip. Repeat `Worst` with the emulator's font scale at 2.0.

Database check (a run on Android leaves these empty; use it after an iPhone run against this worktree's server).

**This query and the ones below are for the local stack only.** They work because `compound` is a superuser there, which skips row-level security. A database owner that isn't a superuser gets no health rows, even after a good upload, so an empty answer there proves nothing. The app's own role, `compound_api`, can't read `users`. To check as that role, look up the person's id separately, then query the health tables alone in a read-only transaction, after `set local role compound_api` and `select set_config('app.user_id', '<id>', true)`.

```bash
docker compose exec -T postgres psql -U compound -d "$DB_NAME" -c "select s.type, s.last_read_at, s.last_synced_at, s.last_data_at from health_sync_status s join users u on u.id = s.user_id where u.email = '$EMAIL' order by s.type"
```

## Check on the iPhone

Everything about HealthKit needs a real iPhone and the internal Release build (`eas build --platform ios --profile device`), because a development build loads its JavaScript from the laptop and can't be trusted on a background wake. The laptop's server must be running and reachable at the address the build was made with. Set these for the SQL below: `DB` is the database in the worktree's `.env`, and `ME` is your sign-in email.

1. **Connect.** Settings, `Apple Health` reads `Not connected`. Open it and tap `Connect Apple Health`. Pass: an alert names your account, and `Cancel` leaves the page as it was. Tap again and choose `Sync`. Pass: Apple's sheet lists Sleep, Steps, Resting Heart Rate and Heart Rate Variability, and not Heart Rate. Turn all on and tap Allow. `Last sync` goes from `Never` to `<1 min ago` within a minute, with a fade (also with Reduce Motion on), and the button now says `Check Health permissions`. An account that has synced before, such as after a reinstall, shows its earlier time instead of `Never`, and nothing fades.
2. **90 days imported.** Pass: about 90 days for each type you have data for, and none older. Steps start with the first whole UTC day, which is a day after the others' earliest possible day.
   ```bash
   docker compose exec -T postgres psql -U compound -d "$DB" -c "select d.type, count(*) as days, min(d.utc_day), max(d.utc_day) from health_day_samples d join users u on u.id = d.user_id where u.email = '$ME' and d.samples <> '{}' group by d.type"
   ```
   Then compare the first hours of steps with the Health app (Browse, Steps, `D`, back to the date in `local_hour`). Pass: hour 0 matches the bar for that local hour, give or take a step of rounding, which shows a walk across the first midnight was counted. If there were no steps around that time, this proves nothing, and the Jest tests are the only evidence.
   ```bash
   docker compose exec -T postgres psql -U compound -d "$DB" -c "select d.utc_day, h.key::int as utc_hour, h.value as steps, (d.utc_day + make_interval(hours => h.key::int)) at time zone 'UTC' at time zone p.time_zone as local_hour from health_day_samples d join users u on u.id = d.user_id join user_profiles p on p.user_id = u.id, jsonb_each(d.samples) h where u.email = '$ME' and d.type = 'steps' order by d.utc_day, utc_hour limit 5"
   ```
3. **Background wake with the app closed.** Do steps 3 and 4 without opening Compound in between, because opening it, or its Settings, syncs by itself and would hide a wake that never came. Run the Database check above and note sleep's `last_synced_at`. Swipe the app away. In the Health app add a Sleep entry with a start time you'll recognise, such as 03:17 (Browse, Sleep, Add Data), and keep the phone unlocked for a minute. **Before opening Compound**, run the query below and the Database check again. Pass: that exact entry is there, its `read_at` is within a minute of saving, and `last_synced_at` has moved on. Record the entry's time, its `read_at` and both `last_synced_at` values with the ticket's results.
   ```bash
   docker compose exec -T postgres psql -U compound -d "$DB" -c "select to_timestamp((s.value->>'start')::bigint / 1000) as start, s.value->>'stage' as stage, to_timestamp((s.value->>'readAt')::bigint / 1000) as read_at from health_day_samples d join users u on u.id = d.user_id, jsonb_each(d.samples) s where u.email = '$ME' and d.type = 'sleep' order by read_at desc limit 5"
   ```
4. **Settings shows it.** Only now open Compound, then Settings, `Apple Health`. Pass: `Last sync` is recent, and matches `last_synced_at` in the Database check above.
5. **Deletion.** Delete that Sleep entry in the Health app. Pass: within a minute it is gone from the query in step 3. Then steps: in the Health app add 1,234 steps (Browse, Steps, Add Data) at an hour today with none, such as 4 am, and open Compound. Pass: the steps query in step 2, with `order by d.utc_day desc, utc_hour desc limit 24`, shows 1234 at that `local_hour`. Delete that entry and open Compound again. Pass: the hour is gone and the other hours are unchanged.
6. **Locked phone.** Swipe Compound away, lock the phone, and leave it for over an hour while walking with it, so a step change wakes the app while it is locked. Unlock it and add a Sleep entry, then a second one a few minutes later. Pass, before opening Compound: everything from the locked hour is on the server, and so are both entries, which shows iOS kept waking the app after the locked wake. Opening it then shows Today, not the sign-in screen.
7. **Server away.** Stop the server, add a Sleep entry, wait a minute, start the server, then open Compound. Pass: the entry arrives, and its `read_at` is when it was added, not when the server came back.
8. **Server back while the app is open.** With Compound open on its Apple Health page, stop the server. Add a Sleep entry in the Health app, return to Compound, wait 10 seconds, then start the server and leave the phone alone with Compound in front. Pass: within a minute and a half `Last sync` says `<1 min ago` and the entry is in the query in step 3, without closing, reopening or tapping anything.
9. **Airplane mode.** With the server running and Compound open, turn on airplane mode, and turn Wi-Fi off too if it stays on. Add a Sleep entry in the Health app, return to Compound and wait a minute. Pass: the entry isn't in the query in step 3. Turn airplane mode off and Wi-Fi back on, then leave Compound in front. Pass: within a minute and a half the entry is in the query once, and its `read_at` is from while the phone was offline. This shows that Compound notices the phone is back online. It can't show whether reconnecting or closing Control Center sent the entry, because both start a sync.
10. **Permissions again.** Tap `Check Health permissions` once more. Pass: the Health app opens. Permissions are under Profile (your picture), Apps, Compound, as the line under the button says.
11. **Another account on the same phone.** Sign out, sign in as someone else, open the page and tap `Connect Apple Health`. Pass: the alert names the new account and says this iPhone will stop syncing to the current one. Tap `Cancel`, add a Sleep entry, then sign back in as yourself. Pass: the entry is under your account and the other has no `health_day_samples` rows.
12. **How it looks.** The Apple Health page and the `Connections` row in light and dark, at the largest text size, and with VoiceOver, which reads each row under `Compound reads` as one item.

## Gotchas

- iOS never says whether a read was allowed. With everything turned off the screen still shows a recent `Last sync`, because sync ran and found nothing.
- Step changes wake the app at most about once an hour; sleep wakes it within seconds.
- Steps are stored under UTC days and hours, so a late evening's steps are under the next `utc_day`.
- Turning Steps off in the Health app leaves the steps already on the server. A day is cleared only when every step sample on it has been deleted.
- After deleting and reinstalling the app, tap `Connect Apple Health` and `Sync` again. The import repeats and adds nothing twice.
- One account at a time syncs from a phone: the latest to choose `Sync`.
