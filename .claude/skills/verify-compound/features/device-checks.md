# Device checks (local database, image cache, network, haptics, HealthKit, crash reports)

A screen for development and internal builds, `compound://dev-device-checks`, exercises the native modules M2 and M3 added to the build: `expo-sqlite` and the `backup-exclusion` module (the local database kept out of iCloud backup), `expo-image` (disk cache), `expo-network`, `expo-haptics`, HealthKit and Sentry. It opens in development builds and in the `device` profile's Release build, which sets `EXPO_PUBLIC_BUILD_KIND=internal`, and never in a TestFlight or App Store build.

## Sub-features

- `device-checks-database` creates `device-check.db` through `openLocalDatabase` and shows its row count and the backup verdict.
- `device-checks-image` loads one remote image, and can load it again with the `disk` cache policy (cached on disk only, not in memory), with the source of each load (`memory`, `disk` or `none`).
- `device-checks-network` shows `online`, `OFFLINE`, or `unknown` before the first network event.
- `device-checks-haptic` taps the haptic engine.
- `device-checks-health` says whether HealthKit is available and the build has its capability, without showing the permission sheet. Android reads `not on this platform`.
- `device-checks-crash-reports` says whether crash reporting is on, or that this build's DSN or settings can't be used. When it is on, `Send test error` reports a JavaScript error, and on an iPhone `Crash the app (native)` crashes it natively. Both carry the text `Device check for seed.person@example.com`, which must never reach Sentry.

## How to get to it (user POV)

- From a development build or a `device` build, signed in or out: open the deep link `compound://dev-device-checks` (guarded by `deviceChecksAllowed`; the flow runs signed in because its cold-restart check waits for `Today`).

## Driving it with Maestro (`flows/device-checks.yaml`)

Preconditions:

- Launch is `READY`, Doctor passes, and `$EMAIL` is signed in on the Today tab. The dev client was built from a tree that has `expo-sqlite`, `expo-image`, `expo-network` and `expo-haptics` (`build-dev-client.sh`; add `--worktree` before a native change is merged), or the screen shows a missing native module error. `EXPO_PUBLIC_SENTRY_DSN` is unset, which it is unless you put one in `apps/mobile/.env`. (`backup-exclusion` is iOS-only and reports `unsupported on this platform` on Android.)
- Run `bash .claude/skills/verify-compound/scripts/run-flow.sh device-checks`. It runs the `online` phase, disables emulator Wi-Fi/data, runs the `offline` phase (including cold restart), and restores Wi-Fi/data on exit even on failure.

Steps covered by `flows/device-checks.yaml`:

- **Database.** Opens `compound://dev-device-checks`, taps `Create database and check backup` twice, confirms `rows: 1` then `rows: 2` (`unsupported on this platform` on Android), and captures `device-checks-database`.
- **Haptic.** Taps `Haptic tap` and confirms no error.
- **Image online.** Taps `Load image (online)`, confirms `loaded from none (policy memory-disk)` and `Cache check image`, and captures `device-checks-image-online`.
- **Image from disk.** Taps `Clear memory cache`, confirms `memory cache cleared: true`, taps `Load image (cache on disk only)`, confirms `loaded from disk (policy disk)`, and captures `device-checks-image-disk`.
- **HealthKit and crash reports.** Scrolls to and taps `Check HealthKit`, confirms `health: not on this platform` and `crash reports: off (this build has no Sentry DSN)` with no `Send test error` or `Crash the app (native)` button, captures `device-checks-health-crash-reports`, and scrolls back up.
- **Network & image offline.** After `run-flow.sh` disables Wi-Fi and data, confirms `network: OFFLINE`, taps `Clear memory cache` and `Load image (online)`, confirms `loaded from disk (policy memory-disk)`, and captures `device-checks-image-offline`.
- **Image after cold restart, offline.** Force-stops and relaunches (`stopApp` + `launchApp` while Metro `:8082` reverse stays up), reopens `compound://dev-device-checks`, confirms `network: OFFLINE`, taps `Load image (online)`, confirms `loaded from disk (policy memory-disk)`, and captures `device-checks-image-offline-reopened`.

## Check on the iPhone

The Swift modules only run on iOS, and the emulator can't show iOS cache behaviour. Steps 1 to 4 use the development build (`eas build --platform ios --profile development`), because they need the laptop's server or Metro. On the laptop run `pnpm --filter @compound/mobile start` with the phone on the same Wi-Fi, sign in, and open `compound://dev-device-checks`.

1. **Backup exclusion.** Tap `Create database and check backup`. Pass: `database at …/Library/Application Support/compound-db/device-check.db`, `inside excluded folder: yes`, `rows: 1`. Tap again for `rows: 2`. Fail: `NO`, `unsupported`, or `failed:`.
2. **Image offline, same session.** Tap `Load image (online)` (`loaded from none`). Turn on airplane mode (`network:` flips to `OFFLINE`). Tap `Clear memory cache`, then `Load image (online)`. Pass: the picture shows and the status reads `loaded from disk`.
3. **Image after a cold restart, offline.** With the image already loaded once, force-close the app and reopen it from the dev client with Wi-Fi on (a development build fetches its JavaScript from the laptop at launch). Open the screen, then turn on airplane mode; the Metro disconnect only shows a warning and the loaded JavaScript keeps running. Tap `Clear memory cache`, then `Load image (online)`. Pass: the picture shows, `network:` reads `OFFLINE`, and the status reads `loaded from disk`, which can only be the disk copy that survived the restart.
4. Optional: `Haptic tap` buzzes.

Steps 5 to 9 use the internal Release build (`eas build --platform ios --profile device`), where crash reporting is on. They work signed out and need no laptop. A development build has no DSN, so it reads `crash reports: off`. The EAS `preview` environment must hold `SENTRY_IOS_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT` and the secret `SENTRY_AUTH_TOKEN`, or the build fails on EAS. The laptop needs none of them to start it. This build carries its own JavaScript, so a change to `src/crashReporting/` is only on the phone after a new `device` build.

In the Sentry project's Security & Privacy settings, **Prevent Storing of IP Addresses** must be on, and Advanced Data Scrubbing must have a rule that removes or masks `$user.geo.**`. Sentry works out a location from the sender's IP address even when it doesn't store the address.

5. **HealthKit capability.** Tap `Check HealthKit`. Pass: `health: available, capability present`, and no permission sheet. Fail: `FAILED: …` (a missing entitlement names itself) or `UNAVAILABLE`.
6. **Signed entitlements.** `Check HealthKit` can't see the background delivery one, so read both from the app's signature. This needs a Mac. Download the build's `.ipa` from its EAS page, unzip it, and run `codesign -d --entitlements :- Payload/Compound.app`. Pass: `com.apple.developer.healthkit` and `com.apple.developer.healthkit.background-delivery` are each followed by `<true/>`. Fail: either is `<false/>` or missing. Searching the binary for the names proves nothing, because an entitlement set to false still has its name there. Record the output and the EAS build id with the ticket's results. Also check that `Payload/Compound.app/PrivacyInfo.xcprivacy` exists.
7. **JavaScript error.** The status reads `crash reports: on (internal, native and JavaScript)`. Tap `Send test error`, note the id after `handed to Sentry as`, then tap it again and note the second id. Pass: the ids differ and both events are in Sentry (Sentry's code drops a repeated error unless the app marks each one as new). Fail: `NOT confirmed as sent`, which means Sentry's code failed or took over 10 seconds. In Sentry, each event is a `RangeError` in environment `internal` with a stack that names `sendTestError` in `testReports.ts` (the app sends only positions, so names here prove the source map upload worked), the app version and the iPhone model.
8. **Native crash.** Tap `Crash the app (native)`; the app closes. Open it again, which is when iOS sends the report. In Sentry, a `CompoundTestCrash` event arrives with the same release, dist and environment as step 7 and a stack that names `CrashReportingModule`. Sentry's Debug Files page (project settings) lists the build's dSYMs; if it doesn't, their upload failed without failing the build.
9. **Nothing personal.** In the events from steps 7 and 8, open the JSON and search for `seed.person`, `Device check for`, `user`, `breadcrumbs` and `ip_address`. Pass: the first two are absent, and the rest are absent or empty, except that `user` may hold a `geo` whose values are all masked. The exception's value reads `[removed]`.

## Gotchas

- A JavaScript error report can arrive with less stack than the error had, on purpose. The stack is missing when the error's message changed after it was thrown. An Android native frame (from a failed native call) has no name, file or line, and an iPhone one gets its name from the dSYMs.
- Backup exclusion (the Swift module), the iOS image cache, HealthKit and native crash reports are checked on the iPhone only, as above.
- Haptics can't be felt or seen on the emulator; a tap that throws no error is all it shows.
- The image comes from picsum.photos, so the online step needs the emulator to have internet.
