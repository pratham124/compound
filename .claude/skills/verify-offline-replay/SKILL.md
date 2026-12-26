---
name: verify-offline-replay
description: Formal check of the promise "an offline replay never creates a duplicate set" (docs/agents/verification.md, M2). Use when a change touches the phone's upload outbox, sync runner or download, the server's sync endpoints or its last-write-wins claim, how the workout kind stores or receives sets, or the workouts and sync_versions tables, and before /ship for such a change.
---

# Verify: an offline replay never creates a duplicate set

**The promise.** However often the phone's uploads are lost, timed out, resent or replayed, each set Pratham logged is stored on the server exactly once, as part of the newest edit of its workout.

**The harm if it breaks.** Training volume and PRs count a set twice, or an older copy of a workout overwrites a later edit, and nothing tells Pratham.

## What runs

`node .claude/skills/verify-offline-replay/run.mjs` (the line in `check.txt`), from the repo root, with Java 11 or later and the local stack up (`pnpm stack:up`). About six minutes, most of it TLC.

1. **TLC on `OfflineReplay.tla` with `OfflineReplay.cfg`**: the model of the code as it is. It must report `No error has been found`.
2. **TLC on each `broken/*.cfg`**: the same model with one guard turned off. Each must fail on the invariant its `\* expect:` line names. This shows the model can still fail; if a broken variant starts passing, the model has stopped describing that guard.
3. **`apps/server/src/workouts/lastWriteWins.test.ts`** against the real server and Postgres. Its fast-check property generates edits of two workouts on several devices, replays each up to twice, shuffles them, splits them into uploads and checks that each workout ends as its newest edit with each set once. This is what catches a change to the real code that the model doesn't know about.
4. **`apps/mobile/src/sync/download.test.ts`** against a real SQLite database. Its fast-check property interleaves another device's edits with downloads that ask again from an already-used cursor, and checks that each workout is stored once as the server's newest version and that nothing queues to upload. The file's other tests cover an edit made here while a download runs.

The script downloads TLA+ tools `v1.7.4` once into `%LOCALAPPDATA%\compound-tla\` (or `~/.cache/compound-tla/`) and refuses a jar whose sha256 differs from the one pinned in `run.mjs`. `--model-only` skips step 3 when the stack is down; say so if you use it. Step 4 needs no stack and always runs.

## The model

Two devices (`phone`, `tablet`), two workouts (`A`, `B`), three changes: `a1` (A on the phone, sets s1 and s2), `a2` (a later edit of A on the tablet that keeps s1 and drops s2) and `b1` (B on the phone, set s3). Up to `MaxSends = 4` uploads and `MaxFetches = 2` downloaded items. Any change can be made in any order; any batch of a device's queued rows can be sent, as many times as the bound allows; a request or its answer can be lost; the server can abort a transaction part-way (deadlock, serialization failure, timeout). Each device keeps its own copy of each workout (`local`), which an edit and a download change, and a queued row uploads the body the copy holds when it is sent, under the row's own rank. Downloads interleave freely with other devices' actions, server transactions and local edits. One device doesn't send or settle an upload while it holds a fetched page it hasn't stored, because `download()` stores each page before the runner does anything else. Without that constraint the model let a device's own upload answer land between fetching a page and storing it, which the code can't do.

| Model | Code |
|---|---|
| `Finish(c)` | the `workout_finished_*` triggers in `apps/mobile/src/localDatabase/migrations/0006-workout-download.ts` (the same as `0004`'s, plus `from_server = 0`): the outbox row is written by the same statement as the finished workout, and the device's copy becomes the edit. The new row also clears the item's `sync_held` record (trigger `sync_outbox_unholds`, `0007-sync-download-state.ts`) |
| `Send(d, batch)` | `pass()` and `upload` in `apps/mobile/src/sync/syncRunner.ts`, with each body from `workoutSyncKind.load` (the copy as it is now); rows stay queued until answered |
| `Fetch(d, i)` | `pullChanges` in `apps/server/src/sync/pullChanges.ts`: one statement reads the item's winning change with the item as stored (`workoutKind.storedBody`) |
| `Receive(d, p)` | `download()` in `syncRunner.ts` and `workoutSyncKind.receive`: one statement writes the copy unless `noNewerChangeHere` (`outbox.ts`) finds a queued or rejected change to it at least as new (an equal one is this phone's own upload coming back before its answer did), or `notHeld` (`downloadState.ts`, table `sync_held`) shows the copy already holds this change or a newer one; it writes `from_server = 1`, which the triggers skip, so nothing is queued. A store is recorded in `sync_held` |
| `held` updated in `Answer(a)` | `settle()` removes each applied or stale row, then records its change in `sync_held` (if newer, and only if the item has no outbox row left: `held.record`'s condition). So the phone's own upload coming back down, even replayed after a lost answer, leaves its copy alone. A stale answer also clears the kind's cursor, so the change that beat it comes down again; the model's downloads may already read any committed winner at any time |
| `LoseRequest`, `LoseAnswer` | offline, a timeout, a killed app; `uploadChanges` in `apps/mobile/src/sync/uploadApi.ts` throws and the rows stay |
| `Answer(a)` | `settle()` in `syncRunner.ts`: applied and stale rows are removed, rejected ones kept |
| `Begin`, `Commit` | `applyChanges` in `apps/server/src/sync/applyChanges.ts`, one `withUser` transaction per upload, changes sorted by item |
| `Step(id)` | one change: the `CLAIM` statement (insert ... on conflict do update ... where newer, returning), then on a win `workoutKind.write` of the row's body in `apps/server/src/workouts/workoutStore.ts` on a savepoint. A transaction's first `Step` also stands for `ONE_UPLOAD_PER_PERSON`, the advisory lock taken just before the first CLAIM and held to commit. `withUser` (`apps/server/src/identity/profileStore.ts`) pins `begin isolation level read committed`, so each CLAIM sees what committed before the lock was granted (tested under a repeatable read default in `pullChanges.test.ts`) |
| `Abort(id)` | an error `applyChanges` doesn't classify as the change's own data (anything outside SQLSTATE classes 22 and 23): the request fails with no answer |
| `Rank[c]` | the `(changed_at, change_key)` pair CLAIM compares |
| lock in `Step` | the `sync_versions` row lock CLAIM takes and holds to commit |

Flags, all `TRUE` for the code as it is: `ClaimIsConditional`, `ClaimLocks`, `OneUploadPerPerson`, `DeleteBeforeInsert`, `SetIdIsPrimaryKey` (`workout_sets` key `(user_id, id)` in `apps/server/migrations/0004_workouts.sql`), `KeepRowsUntilAnswered`, `ReceiveGuard`, `OutboxClearsHeld` (`broken/held-not-cleared.cfg` turns it off and expects `HeldIsTrue`). The row lock and the upload lock each keep two claims of an item apart, so `broken/claim-without-lock.cfg` turns both off; the upload lock's own job, keeping download numbers in commit order, is below the model's level (see Not covered). `broken/receive-unguarded.cfg` turns `ReceiveGuard` off.

Invariants: `NoDuplicateSet` (the promise), `StoredIsWinner` (a workout's stored sets are exactly its winning change's, which also fails if a row could win with a body downloaded from a newer change), `NewestWins` (no change the server answered for is newer than what it stores), `NothingLost` (the phone drops a row only once the server holds that change or a newer one), `QuiescentSynced` (with nothing queued, in flight or rejected, the server holds every workout's newest change), `LocalKeepsUnsent` (a download never replaces an edit a device still holds unsent with an older one), `HeldIsTrue` (a copy recorded in `sync_held` as holding a change really holds it or a newer one, so a download skipped because of the record never leaves the copy behind; turning `ReceiveGuard` off also breaks it, after `LocalKeepsUnsent`).

**Not covered.** The other kinds that sync the same way, routines and custom exercises (each has its own replay property test, `routineSync.test.ts` and `customExerciseSync.test.ts` in `apps/server/src/workouts/`); a workout arriving before the custom exercise it uses (tested in `customExerciseSync.test.ts`); rejections caused by a set id that belongs to another workout (the model gives each workout its own set ids); phone clock skew (last write wins by the phone's clock is an accepted limit); changes rejected before the claim (`unknown-kind`, `invalid-change`, `invalid-body`, `too-large`, `clock`), which store nothing and are kept on the phone like any rejection (tested in `apps/server/src/sync/applyChanges.test.ts` and `syncRunner.test.ts`); the account-switch guard in `apps/mobile/src/sync/OutboxSync.tsx` and per-person download cursors (tested in `OutboxSync.test.tsx`) and the per-person outbox reads (tested in `syncRunner.test.ts`); the retry and wake-up timing in `syncRunner.ts` (tested in `syncRunner.test.ts` and `OutboxSync.test.tsx`); the download cursor and paging (`seq`, `(seq, item_id)` order and the upload lock that keeps numbers in commit order): the model lets a download read any committed winner at any time, and that a cursor never skips one is tested in `apps/server/src/sync/pullChanges.test.ts`; a download queuing the item it writes (the `from_server` trigger skip), tested by the property in `apps/mobile/src/sync/download.test.ts`; a workout in progress not being replaced by a download (tested in `download.test.ts`); rejections for the phone's clock (the model has none): such a row doesn't hold back a download, and a download that stores over its item drops it (tested in `download.test.ts`); bodies an app version can't read, parked in `sync_unreadable` and downloaded again after an update (tested in `download.test.ts`); a failed upload no longer stopping the download (the model's free interleaving already allows a download at any time; tested in `download.test.ts`); row-level security (tested in `apps/server/src/workouts/isolation.test.ts`); more than two items, three changes, four uploads or two downloaded items.

## Reading a result

Read every TLC result with the pstack `/statechart` skill: on a violation it tells the shortest path as plain steps, and on a pass it draws how the system moves between states.

- **The main model fails.** Replay the trace against the code, step by step, using the table above. If every step can happen in the code, it's a bug: report it to Pratham with the steps in the code's words, and don't change the property or the model to make it pass. If a step can't happen, the model is wrong: fix the model and say what was wrong.
- **A broken variant passes.** The model no longer exercises that guard. Fix the model.
- **The real-code step fails.** fast-check prints the counterexample (the planned edits, the batch size and the shuffle). It's a bug in the code unless the test itself is out of date with an intended change.

## When the covered code changes on purpose

Update the model so each changed step again points at code a reviewer can open, rerun, and move the sync commit below forward only once the model describes the code at the new commit. If the change alters the promise itself, the property changes too, and the PR says why. `/maintain-formal-verification-skill` covers changes that skipped this.

## Coverage

`covers.txt` lists the covered files. Last confirmed to describe the code: `a0821b85e7dfc459fdae3a14b62623082ec0875e` plus the #53 work (custom exercises), before it was committed. Since #62 merged (`7550752`), the covered code has changed only by formatting and by queries that read finished workouts (`lastTimes`, `records` and, from #54, `past` in `apps/mobile/src/workout/workoutStore.ts`), which the model leaves out because they write nothing. The first maintain run after #53 merges sets this to the merge commit.
