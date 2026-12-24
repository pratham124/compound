# Infra

Terraform for the always-on and load-test setups on AWS (PRD section 12).
Filled from M6.

## Local stack

Docker Compose runs Postgres, Valkey, an SQS emulator (ElasticMQ) and a tick sender that
stands in for EventBridge Scheduler. CI starts the same stack before its tests.

```sh
cp .env.example .env              # git-ignored; placeholders work as they are
pnpm stack:up                     # starts everything and waits until healthy
pnpm --filter @compound/server dev
pnpm stack:down                   # stops and removes the containers (data volume stays)
```

The stack is shared by every worktree, on one set of ports. `pnpm stack:down` in any of them
stops it for all. The ticker's files are bind-mounted from whichever checkout last ran
`pnpm stack:up`; if that worktree is deleted, rerun `pnpm stack:up` from the main checkout.

Each worktree gets its own database inside that one Postgres, so parallel tickets don't see each
other's migrations or data. In a new worktree run `pnpm db:worktree create` (the worktree skill
runs it): it creates `compound_wt_<worktree folder name>` and points the worktree's `.env` at it,
and the server migrates it on first start. Run `pnpm db:worktree reset` after editing a migration
that is already applied, since migrations never re-run. Run `pnpm db:worktree drop` before
removing a worktree, and `pnpm db:worktree prune` (`--dry-run` lists first) from the main checkout
to drop the databases of worktrees that are already gone. Valkey, SQS, port 3000 and the
emulator stay shared, so run only one `verify-compound` at a time; its launch already refuses a
busy :3000. When a rebase brings in a migration with the same number as one on the branch, the
branch renumbers its own migration and runs `pnpm db:worktree reset`.

The server tests need the stack running. For the phone on home Wi-Fi, copy
`apps/mobile/.env.example` to `apps/mobile/.env` and put the laptop's address in it, then
restart Metro so it picks the address up. Windows Firewall must allow inbound TCP 3000 on the
private network, and Windows may class the home Wi-Fi as Public, where Node is blocked: set the
network's profile type to Private, then, from an admin PowerShell:
`New-NetFirewallRule -DisplayName "Compound dev server" -Direction Inbound -Protocol TCP -LocalPort 3000 -Profile Private -Action Allow`.
