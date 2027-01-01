# Health

What a person's phone read from Apple Health. `POST /me/health/uploads` (`routes.ts`) takes one read, described by `HealthUpload` in `@compound/contracts`, and `GET /me/health/sync-status` says when the last one arrived. `GET /health`, whether the server is running, is something else (`../health.ts`). `healthStore.ts` is the module's one data-access place.

Both routes check the session before the body is read. A list over its limit is refused before its items are looked at, and a refused upload gets one fixed message, so neither the answer nor the log grows with a bad upload or holds health data.

The module owns four tables (`migrations/0011_health.sql`), all keyed by `user_id` first under forced row-level security:

- `health_day_samples`: one row per person, UTC day and type. `samples` is a JSON object keyed by Apple Health's own sample id, or by UTC hour for steps.
- `health_deleted_samples`: every deletion, kept for good.
- `health_pending_summary_days`: UTC days whose samples changed since their summaries were built.
- `health_sync_status`: per type, the latest read, the latest upload, and the latest read that brought new data.

## Sending an upload twice, or late, is harmless

- **Samples** never change in Apple Health, so storing one under its id again does nothing. A sample keeps the `readAt` it first arrived with.
- **Deletions** win whatever order uploads arrive in, because each is remembered and checked before a sample is stored. One upload at a time per person (an advisory lock held to commit) keeps a sample and its deletion from passing each other.
- **Steps** come as whole UTC days, and a day is replaced only by a later read. Every later read is recorded as the latest, even when its steps are the same, so an older one arriving after it still loses. That compares the phone's own clock exactly as sent (`client_read_at`). Clamping it to the server's clock would make a retry from a phone that runs ahead look newer each time.
- A change that alters nothing marks no day.

## UTC days

A sample's row is the UTC date it starts on, worked out here from its start. A local date would move when the person changes time zone, and the same sample could then be in two rows. Anything that needs a local day or a sleep night reads the rows either side and uses the samples' own times. Hourly steps follow UTC hours too, so where the offset isn't a whole number of hours (Newfoundland, India), a local day's steps can be out by up to half an hour at each end.

## Rebuilding summaries

`generation` goes up by one with every change to a day. Whatever rebuilds a day reads its `generation`, builds the summary, and removes the row only if the number is still the same. `marked_at` can't be used for that, because it is when a transaction began, not when it committed.
