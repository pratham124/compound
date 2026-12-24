// Gives each git worktree its own database in the shared local Postgres, so parallel tickets don't see each other's
// migrations and data. Run from a checkout's root with the stack up: pnpm db:worktree create|reset|drop|prune [--dry-run]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PREFIX = 'compound_wt_';
const MAX_NAME_BYTES = 63;
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const DUPLICATE_DATABASE = '42P04';

const sameFile = (path) => path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();

// Postgres cuts identifiers at 63 bytes, so two long worktree names sharing a start would collide without the hash.
export function databaseNameFor(worktreeName) {
  const name = PREFIX + worktreeName.toLowerCase().replaceAll(/[^a-z0-9]/g, '_');

  if (Buffer.byteLength(name) <= MAX_NAME_BYTES) return name;

  const hash = createHash('sha256').update(worktreeName).digest('hex').slice(0, 8);

  return `${name.slice(0, MAX_NAME_BYTES - 9)}_${hash}`;
}

export function readEnvValue(envText, key) {
  return envText.match(new RegExp(`^${key}=["']?([^"'\\r\\n]*)`, 'm'))?.[1];
}

// Only the database in the DATABASE_URL line changes; every other byte of the file, line endings included, stays.
export function withDatabase(envText, database) {
  const line = /^(DATABASE_URL=["']?[^/\r\n]*\/\/[^/\r\n]*\/)([^"'?\r\n]*)/m;

  if (!line.test(envText))
    throw new Error('DATABASE_URL in .env is not a postgres://host/database URL.');

  return envText.replace(line, (_, before) => `${before}${database}`);
}

export const databaseOf = (url) => decodeURIComponent(new URL(url).pathname.slice(1));

export function worktreePathsFrom(porcelain) {
  return porcelain
    .split(/\r?\n/)
    .filter((line) => line.startsWith('worktree '))
    .map((line) => sameFile(line.slice('worktree '.length)));
}

// A database with no comment is skipped: create makes the database before it writes the comment.
export function staleDatabases(databases, livePaths) {
  return databases.filter(
    ({ comment }) => comment !== null && !livePaths.includes(sameFile(comment)),
  );
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

function checkout() {
  const root = git('rev-parse', '--show-toplevel');

  const linked =
    sameFile(resolve(git('rev-parse', '--git-dir'))) !==
    sameFile(resolve(git('rev-parse', '--git-common-dir')));

  return { root, linked, envPath: join(root, '.env') };
}

function readEnv(envPath) {
  if (!existsSync(envPath))
    throw new Error(`${envPath} does not exist. Copy .env.example to .env first.`);

  const text = readFileSync(envPath, 'utf8');
  const url = readEnvValue(text, 'DATABASE_URL');

  if (url === undefined) throw new Error(`${envPath} has no DATABASE_URL line.`);

  return { text, url };
}

function maintenanceUrl(url) {
  const parsed = new URL(url);

  if (!LOCAL_HOSTS.includes(parsed.hostname)) {
    throw new Error(
      `Refusing to create or drop databases on ${parsed.hostname}; this only runs against a local database.`,
    );
  }

  parsed.pathname = '/postgres';

  return parsed.href;
}

async function withAdmin(url, run) {
  const { Client } = createRequire(new URL('../apps/server/package.json', import.meta.url))('pg');
  const admin = new Client({ connectionString: maintenanceUrl(url) });

  await admin.connect();

  try {
    return await run(admin);
  } finally {
    await admin.end();
  }
}

const quote = (name) => `"${name}"`;

async function createDatabase(admin, name, path) {
  const exists = await admin.query('select 1 from pg_database where datname = $1', [name]);

  if (exists.rowCount === 0) {
    await admin.query(`create database ${quote(name)}`).catch((error) => {
      if (error.code !== DUPLICATE_DATABASE) throw error;
    });
  }

  await admin.query(`comment on database ${quote(name)} is ${admin.escapeLiteral(path)}`);

  return exists.rowCount === 0;
}

async function dropDatabase(admin, name) {
  if (!name.startsWith(PREFIX))
    throw new Error(`Refusing to drop ${name}: only ${PREFIX}* databases belong to a worktree.`);

  await admin.query(`drop database if exists ${quote(name)} with (force)`);
}

function pointEnvAt(envPath, database) {
  const { text } = readEnv(envPath);
  const next = withDatabase(text, database);

  if (next === text) return false;

  writeFileSync(envPath, next);

  return true;
}

function requireLinkedWorktree({ linked, root }) {
  if (!linked) {
    throw new Error(
      `${root} is the main checkout, which keeps the shared database. Run this in a linked worktree.`,
    );
  }
}

async function create() {
  const here = checkout();

  requireLinkedWorktree(here);

  const name = databaseNameFor(here.root.split('/').pop());
  const { url } = readEnv(here.envPath);
  const made = await withAdmin(url, (admin) => createDatabase(admin, name, here.root));
  const changed = pointEnvAt(here.envPath, name);

  console.log(
    `${name}: ${made ? 'created' : 'already existed'}, .env ${changed ? 'now points at it' : 'already pointed at it'}.`,
  );
}

async function reset() {
  const here = checkout();

  requireLinkedWorktree(here);

  const name = databaseNameFor(here.root.split('/').pop());
  const { url } = readEnv(here.envPath);

  await withAdmin(url, async (admin) => {
    await dropDatabase(admin, name);

    await createDatabase(admin, name, here.root);
  });

  const changed = pointEnvAt(here.envPath, name);

  console.log(
    `${name}: dropped and recreated empty, .env ${changed ? 'now points at it' : 'already pointed at it'}.`,
  );
}

async function drop() {
  const here = checkout();

  requireLinkedWorktree(here);

  const name = databaseNameFor(here.root.split('/').pop());
  const { text, url } = readEnv(here.envPath);
  const shared = readEnvValue(text, 'POSTGRES_DB') ?? 'compound';

  await withAdmin(url, (admin) => dropDatabase(admin, name));

  pointEnvAt(here.envPath, shared);

  console.log(`${name}: dropped, .env points back at ${shared}.`);
}

async function prune(dryRun) {
  const { envPath } = checkout();
  const { url } = readEnv(envPath);
  const live = worktreePathsFrom(git('worktree', 'list', '--porcelain'));

  await withAdmin(url, async (admin) => {
    const found = await admin.query(
      "select datname as name, shobj_description(oid, 'pg_database') as comment from pg_database where datname like 'compound\\_wt\\_%' order by datname",
    );

    const stale = staleDatabases(found.rows, live);

    for (const { name } of found.rows.filter((row) => row.comment === null)) {
      console.log(`${name}: has no worktree path comment, left alone.`);
    }

    for (const { name, comment } of stale) {
      if (!dryRun) await dropDatabase(admin, name);

      console.log(
        `${name}: ${dryRun ? 'would drop' : 'dropped'}, its worktree ${comment} is gone.`,
      );
    }

    console.log(
      `${found.rowCount} worktree database(s), ${stale.length} ${dryRun ? 'to drop' : 'dropped'}.`,
    );
  });
}

async function main([command, ...flags]) {
  if (command === 'create') return create();

  if (command === 'reset') return reset();

  if (command === 'drop') return drop();

  if (command === 'prune') return prune(flags.includes('--dry-run'));

  throw new Error('Usage: pnpm db:worktree create | reset | drop | prune [--dry-run]');
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);

    process.exitCode = 1;
  });
}
