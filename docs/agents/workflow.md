# How Compound gets built

Claude plans and coordinates. Each piece of work is written by one model and reviewed by another: by default Claude writes the code and Gemini 4 Neon reviews it, but each role can run on either. Pratham makes every decision that changes the product, and he merges.

The skills that run this workflow (`/implement`, `/review-ticket`, `/ship`) and their helper scripts are Pratham's personal Claude Code setup, so they live in his home folder, not in this repo. This page explains how they fit together. The repo-side pieces they use are `AGENTS.md` (which `CLAUDE.md` imports), `CODING_STANDARDS.md`, `docs/agents/review-rules.md` (what the reviewers check), `docs/agents/ship-settings.yaml` (what `/ship` runs), the `verify-compound` skill, and the gate scripts in `scripts/verification/`.

## The stages

![Development workflow: one milestone, ticket by ticket](../architecture/development-workflow.svg)

[Open the interactive version](https://pratham124.github.io/compound/architecture/development-workflow.html).

Each ticket goes through three T3 Code threads (orchestrator model from `~/.claude/agent-roles.yaml`). `/implement` builds it and stops at a handback. `/review-ticket` is Pratham's review, and ends with his commit. `/ship` takes the commit to a pull request with green CI. A milestone repeats that loop for each ticket whose blockers are closed.

## Inside `/implement`

![/implement: how the orchestrator runs one ticket](../architecture/ticket-orchestration.svg)

[Open the interactive version](https://pratham124.github.io/compound/architecture/ticket-orchestration.html).

`/implement` is an orchestrator. It writes and reviews no code. It starts each role (builder, reviewer, re-checker) as its own T3 thread, passes reports between them, and stops whenever a decision is Pratham's. The orchestrator model and every role's default/backup live in `~/.claude/agent-roles.yaml` (`orchestrator_model` is Gemini 4 Neon by default since 2026-12-22, with Claude Opus as backup).

## One model writes, another checks

A model is bad at catching its own mistakes, because the reasoning that produced a bug is the same reasoning that reviews it. A different model notices different things. So each important piece of work gets read by a model that didn't write it:

- The PRD, before it's split into tickets.
- The ticket's code, in `/implement`.
- The builder's fixes and Pratham's own changes, in `/ship`.

## Roles and models

Each role runs as a T3 thread bound to the issue's worktree, with Full access:

| Role | Does | Default model | Backup |
|---|---|---|---|
| builder | builds the ticket, fixes review findings, makes Pratham's changes in `/review-ticket` | Claude Opus | Neon |
| reviewer | reviews the ticket once in `/implement`; the security auditor and test engineer use its model too | Neon | Claude Opus |
| rechecker | checks the builder's fixes once | Neon | Claude Opus |
| ship_reviewer | reviews everything changed after `/implement`'s review | Neon | Claude Opus |
| fixer | `/ship`'s feature files, and check and CI fixes | Claude Opus | Neon |
| helper | lookups in `/review-ticket` | Claude Haiku | Gemini Carbon |

The defaults live in Pratham's `~/.claude/agent-roles.yaml` (the single source of truth for every role's model and backup). A run can override them in plain words, such as `/implement 63 use neon for the builder`, and its first reply names each role's model. When a provider hits its usage limit, the role restarts on its backup and the handback says so. Each run records its threads in `.ticket/threads.json` and its current step in `.ticket/progress.md`, so `/review-ticket` sends changes to the thread that built the ticket and a run cut off by a limit can resume.

Run from a Claude Code terminal instead, the roles become Claude subagents, and a Neon review falls back to one `agy` command that Pratham runs himself. Claude never runs `agy`, because section 6 of Antigravity's terms bars other software from using Pratham's Antigravity sign-in.

## Each stage starts in a fresh thread

Every turn re-reads the whole conversation so far. In the first two milestones, `/ticket` windows (now `/implement`) reached 500,000 to 670,000 tokens of context, and 98% of their tokens went to review chat after the code was done. Splitting build, review, and ship into separate threads keeps each one short. Inside each, role threads do the file reading, because a file read by the orchestrator is re-read on every later turn.

Each issue also gets its own worktree, so several threads can build different issues at once without touching each other's files. `.claude/hooks/require-worktree.mjs` blocks edits to tracked files in the main checkout for the same reason. Each worktree also gets its own database in the shared local Postgres (`pnpm db:worktree create`, run by `/worktree`; see `infra/README.md`), so one ticket's migrations and test data never reach another's. Valkey, port 3000 and the emulator stay shared, so only one `verify-compound` run drives the app at a time.

## Plan before you split

Pick the planning skill by the size of the idea. `wayfinder` is for an idea too big for one window: it creates a `wayfinder:map` issue with one child issue per decision, settled one at a time. `grill-with-docs` is for an idea that fits one sitting. Either way, the result goes into `docs/prd/README.md`. `/implement` refuses `wayfinder:*` issues, because they hold decisions, not build work.

Neon critiques the PRD before `/to-tickets` splits it. A gap found then costs one edit to the PRD. The same gap found after building costs a ticket. `/to-tickets` runs one milestone at a time, so each milestone's tickets start from what the last milestone taught.

## High-stakes changes stop for Pratham

Some changes pass every local test and then break in production: sign-in and sessions, database roles and row-level security, migrations that drop or rewrite data, and secrets. For each of these, the builder writes a plan before any code. `/implement` has a fresh reviewer on the reviewer's model try to find holes in the plan, then shows Pratham the plan and the surviving doubts. The builder continues only after a clear yes, and each plan needs its own yes.

On these tickets, a security auditor and a test engineer review alongside the reviewer. The three never see each other's work, so none of them can steer the others. The builder fixes the serious findings from all three in one pass. Where they disagree, or the builder disputes a finding, the handback lists both sides for Pratham to decide.

## Reviews don't loop

A review always finds something new, so a loop that runs until every comment is addressed never ends. Before this workflow, the review pipeline on issue 51 ran several rounds, and the last round still found 17 problems. So each review step is capped:

1. The reviewer reviews the ticket once.
2. The builder fixes the serious findings once.
3. The rechecker checks only those fixes, once, and marks each finding Fixed, Partly fixed, Not fixed, or Disputed. Anything not fixed goes to Pratham in the handback.
4. In `/ship`, the ship reviewer reviews everything that changed after the first review: the builder's fixes and Pratham's own changes. `/implement` saves a git ref right after the first review, `refs/ticket/<n>-reviewed`, so `/ship` knows where that starts.

## How verification fits in

Tests check the cases someone thought to write. The verification skills check the app the way a person uses it, and prove the few rules that must always hold. `docs/agents/verification.md` has the full rules.

### `verify-compound` drives the app on screen at milestone end

Per ticket, verification uses Jest (`pnpm test`), server tests against the local Docker stack, and Pratham checking UI and device behaviour on his iPhone via `/run-on-iphone`. The `/implement` builder keeps `.claude/skills/verify-compound/features/` in step with each feature so behaviour, handles, and iPhone checks stay current, `/ship` fills any feature-file gap a branch built outside `/implement` left, and the `check-sync.mjs` gate fails a ship when app code changed without a feature-file change.

`.claude/skills/verify-compound/` starts the local stack and the Android emulator, signs in a test person, and runs each feature's Maestro flow, which taps through the screens and takes screenshots in one command. It has one feature file per feature in `features/` and one flow per feature in `flows/` (slow restart and offline steps sit in separate deep flows, and worst-case data in fixtures flows). At the end of each milestone, `maintain-verification-skill` syncs the Maestro flows to the feature map, drives every feature with `run-flow.sh --deep`, and fixes what drifted. A flow that fails is rerun once, and one that passes on the retry is reported as flaky, not failed.

### Formal checks prove a rule always holds

A formal check is a small model or test harness that proves one rule for every case, not only the cases a test tries. It is a skill with a `covers.txt`, which lists the code it covers, and a `check.txt`, which holds the command that runs it. The rules worth proving are the "Promises to verify" in `docs/agents/verification.md`. Each check is created in the ticket that implements its promise, the first in issue #52.

After that, a ticket that changes covered code updates the check, and `/ship` runs every check whose covered code changed. Nothing edits a check to make it pass, because a failing check can mean a real bug. At milestone end, the sweep reruns every check and reports new code that deserves one, without creating it, because choosing what to prove is Pratham's call.

## What only Pratham decides

- Committing his code. Agents leave their work uncommitted so he can read it with `git diff`. The only commits made without asking are `/ship`'s own feature-file and fix commits, because typing `/ship` is his request for them.
- Merging.
- Each high-stakes plan.
- Design decisions from `break-ui`, motion ideas, and any finding marked as his call. After he corrects the UI in `/review-ticket`, `/learn-taste` turns the corrections into rules for the next builder.

## Between milestones

When every ticket in a milestone is merged:

1. `/retro` on the milestone.
2. pstack's `maintain-verification-skill` and `maintain-formal-verification-skill`.
3. If the milestone changed something the PRD assumed, `/grill-with-docs` updates the PRD, and Neon critiques the changed part.
4. `/to-tickets` for the next milestone, in a fresh Claude window on main.
