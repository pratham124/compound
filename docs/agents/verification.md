# Keep verification in step with the code

Pstack's verification skills are marked so they can't be invoked as skills. Follow them by reading the skill file from the newest pstack version: `~/.claude/plugins/cache/*/pstack/<newest>/skills/<name>/SKILL.md`. The pstack adapter at `docs/harness/claude-code.md` explains how its Cursor names map to Claude Code.

## Shipping a PR

Ship every PR with `/ship` (a user skill in `~/.claude/skills/ship/`), from the PR's worktree once its work is committed. Start Docker Desktop first if `docker info` fails, because the server tests need the local stack.

What it does, in order:
- **Post-review changes:** `/ship` reviews only the changes made after `/implement`'s review, against the `refs/ticket/<n>-reviewed` snapshot. The rest was reviewed in `/implement`.
- **Rebase** onto `origin/main`, then the **checks** CI runs (`pnpm lint`, `pnpm typecheck`, `pnpm test:non-superuser`, `pnpm test`).
- **Feature files:** creates or updates the feature-map files in `.claude/skills/verify-*/features/`, following `document.instructions` in `docs/agents/ship-settings.yaml`. Skipped when `node scripts/verification/pipeline-skips.mjs` prints `test` (docs or tooling only).
- **Gate `verification-sync`** fails if app code changed without a feature-map change, or a formal check's covered code changed without its skill changing.
- **Gate `formal-checks`** runs each formal check whose covered code changed.
- **PR and CI:** pushes, opens the PR from the template and fixes failing CI at most twice.

Run by hand, the gate scripts print their findings to stderr and exit 0, so read their output rather than the exit code.

## Per-ticket vs milestone-end verification

- **Per ticket (`/implement`, `/review-ticket`, `/ship`):** verify with Jest (`pnpm test`), server tests against the local Docker stack, and Pratham testing UI and device behaviour on his iPhone via `/run-on-iphone`. Keep `.claude/skills/verify-compound/features/` in step with app changes (enforced by the `verification-sync` gate) so feature behaviour, handles, and iPhone checks stay current. Do not boot the Android emulator or run `verify-compound` Maestro flows per ticket. (Expo Web does not boot Compound because `react-native-web` is not installed and the app imports native-only modules such as `expo-secure-store`, `expo-sqlite`, `expo-glass-effect`, `expo-apple-authentication`, and `react-native-sortables` directly.)
- **Milestone end (`maintain-verification-skill`):** `verify-compound` in `.claude/skills/verify-compound/` drives the app on an Android emulator against the local stack via Maestro flows (`flows/<feature>.yaml`, run with `scripts/run-flow.sh --deep`), and each feature file lists what only the iPhone can check. Follow pstack's `maintain-verification-skill` at the end of each milestone, and after any change that breaks the skill itself (a new stack service or port, or a native module that needs `scripts/build-dev-client.sh`). It syncs the Maestro flows to the updated feature map, drives every feature with `run-flow.sh --deep` (including restart, offline-recovery, and fixture flows), and fixes the feature map, flows, `SKILL.md` and the scripts in one PR.

`.claude/skills/verify-compound/depends.txt` lists the files the skill's `SKILL.md` and scripts depend on (compose, the server's start and sign-in code path, the app's package id and sign-in labels), and the `verification-sync` gate fails when one changes and nothing in the skill outside `features/` does; the `No verification update:` commit line is the escape.

## Formal verification (any skill with a `covers.txt`)

Each formal verification skill has two small files next to its `SKILL.md`:
- `covers.txt`: the code it covers, one repo-relative path or directory prefix per line, `#` for comments.
- `check.txt`: one command that runs the check from the repo root (first non-comment line).

Write both when you create one with `create-formal-verification-skill`.

Keeping the model right is the author's job before `/ship`. When a PR changes covered code, follow `maintain-formal-verification-skill` for that check: update the model or harness and the sync commit, rerun it, and commit those changes in the same PR. If it finds a bug in the code, report it to Pratham instead of changing the property to match.

Once a formal check exists, also run `maintain-formal-verification-skill` across every check at the end of each milestone, alongside `maintain-verification-skill`. It catches what skipped the per-PR step: merges, `No verification update:` escapes, and drift across many commits, where a check keeps passing while describing code that no longer exists.

`maintain-formal-verification-skill` only updates checks that already exist. It never creates one, so new checks come from these two rules:
- **A PR that implements a promise below** follows `create-formal-verification-skill` for it in the same PR, including `covers.txt` and `check.txt`. Run it once the code exists, because there's nothing to verify before then.
- **A maintain run that reports uncovered code** (new code that should have its own check): tell Pratham in the PR description and in your reply. Don't create the check unasked, because choosing a promise to verify is his call.

Promises to verify, in milestone order (these are the ones tests rarely reach):
- **M2:** an offline replay never creates a duplicate set.
- **M4:** bank sync never misses or doubles a transaction when webhooks overlap.
- **M4:** a budget alert fires at most once per category per month.
- **M5:** the chat allowance is never overspent by more than 1%.

## When a change really updates nothing a check describes

Put a scoped escape line with a reason in a commit message so bypassing one gate never silences the others (gates can't see the PR body, so it has to be in a commit):
- `No formal check update (<skill>): <reason>` — skips only `formal-stale-<skill>` (for example, a read-only query added to a file listed in `covers.txt`).
- `No skill update (<skill>): <reason>` — skips only `skill-stale-<skill>` (for example, a comment-only edit to a `depends.txt` file).
- `No feature map update: <reason>` — skips only `app-map-stale` (for example, an internal refactor with identical user-facing behavior).
- `No verification update: <reason>` — skips every check in `check-sync.mjs`; reserve it for changes that genuinely affect none of the three.
