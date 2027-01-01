# Apple Health on the phone

- `healthKit.ts` loads the native library, on iOS only.
- `healthSource.ts` turns that library into Compound's own terms: pages of samples, whole days of steps, and one call when anything changes.
- `healthSync.ts` is the engine: read everything new, queue it, send it. When it runs is up to its own scheduler (`../sync/syncScheduler.ts`).
- `healthSyncStore.ts` keeps the connection, how far each type has been read, the steps last queued, which days each step sample covers, and the queue (`0013-health-sync` in `../localDatabase/`).
- `confirmConnect.ts` asks before a phone's data goes to an account.
- `deviceHealthSync.ts` wires those to the real phone, and `start.ts` starts it from `index.ts`.

## Background wakes

The library stores the types to watch and registers Apple's observer queries natively at each launch, before any JavaScript runs. It calls Apple's completion handler as soon as a change arrives, then holds the app awake for about 25 seconds. Sync starts from `index.ts` rather than a screen, and takes the account from the local database rather than the session, because a launch on a locked phone can't read the session from the Keychain and would look signed out.

If iOS refuses to watch for changes, every later pass tries again until it works.

Whatever woke the app, a pass reads all four types. Apple announces a change once, so one that came while the phone was locked is only found by looking. A read that fails keeps its place, and the error is the only sign to go by: in #22 `isProtectedDataAvailable()` said true while reads were being refused.

## Retries

An upload stays queued until the server has it. When the server can't be reached, times out or answers with a 5xx, the next pass runs after 5 seconds, 15 seconds, 1 minute, then every 5 minutes. Reconnecting, opening the app or a change in Apple Health runs one at once instead and starts the delays over.

A retry that comes due while the app isn't in front, or while the phone is known to be offline, is dropped, because returning to the app or reconnecting runs a pass anyway. Any pass while the phone is known to be offline still reads Apple Health and queues what it finds, but asks the server nothing. A locked Keychain, a 401 or someone else's session isn't retried either: it waits for the next wake. Every pass, retries included, reads the session and the connection again before it sends anything.

## What is sent

- Sleep, resting heart rate and HRV go up sample by sample, with deletions, from an anchor per type. A page is queued before its anchor moves on, so a crash in between sends it twice, and the server ignores the second.
- Steps go up as hourly totals, in whole UTC days. A new step sample, read from an anchor, says which days to total again. Apple reports a deletion by id with no date, so the phone remembers which UTC days each sample covers (`health_step_samples`, no counts). Only days that differ from what was last sent go up. A day is cleared only once every sample seen on it has been deleted. If some haven't been, the person has stopped sharing that day, and the server keeps it.
- Totals are read from a day before the first one needed, so a walk across midnight UTC is counted in hour 0. That extra day is never sent.
- The import starts exactly 90 days before connecting. Steps start with the first whole UTC day after that, including the part of a walk that began the evening before.
- A day of steps the server would refuse is left out and looked at again on the next pass. A queued upload this version can't read is set aside, so neither holds up the rest.
- An upload keeps the time it was read (`readAt`) however long it waits.
- iOS gives access to the app, not to a person, so connecting an account always asks first and names it.
- Before sending, the phone asks the server whose session it holds (`/me`), so one person's data never goes up under another's account.

## What stays on the phone

All of it is in the local database, which is left out of backups.

- The hourly steps last sent (`health_step_days`) are kept for 90 days, and older ones are removed after each successful read. `health_step_samples` stays, so deleting an older walk still corrects its day.
- An upload is removed once the server has it.
- **Unlinking Apple Health** isn't built. When it is, it must delete that person's rows from all five `health_` tables, uploads still waiting included. Signing out leaves them, so the same person carries on where they stopped.
- **Deleting the account** must leave none of it behind. The plan is to delete the whole local database (`../localDatabase/README.md`). If other people's data on the phone has to stay, delete the person's rows from the five tables instead.
