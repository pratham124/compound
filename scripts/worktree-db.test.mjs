// Unit tests for the pure parts of worktree-db.mjs, and one run of its commands in a throwaway git worktree against
// the local stack, with a temp .env and a database named after the temp folder.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  databaseNameFor,
  databaseOf,
  readEnvValue,
  staleDatabases,
  withDatabase,
  worktreePathsFrom,
} from './worktree-db.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'worktree-db.mjs');
const dirs = [];

after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('databaseNameFor', () => {
  test('lowercases and replaces every other character with an underscore', () => {
    assert.equal(
      databaseNameFor('whealthy-58-Routines.by hand'),
      'compound_wt_whealthy_58_routines_by_hand',
    );
  });

  test('keeps a name that is exactly 63 bytes', () => {
    const name = databaseNameFor('a'.repeat(63 - 'compound_wt_'.length));

    assert.equal(Buffer.byteLength(name), 63);
    assert.ok(name.endsWith('a'));
  });

  test('truncates a longer name to 63 bytes and ends it with a hash of the full name, so long names sharing a start differ', () => {
    const first = databaseNameFor(`whealthy-${'x'.repeat(60)}-one`);
    const second = databaseNameFor(`whealthy-${'x'.repeat(60)}-two`);

    assert.equal(Buffer.byteLength(first), 63);
    assert.match(first, /_[0-9a-f]{8}$/);
    assert.notEqual(first, second);
  });
});

describe('withDatabase', () => {
  const url = 'postgres://compound:pw@localhost:5433/compound';

  test('changes only the database in DATABASE_URL and leaves other lines and CRLF endings as they were', () => {
    const before = `POSTGRES_DB=compound\r\n# a comment\r\nDATABASE_URL=${url}\r\nVALKEY_URL=redis://localhost:6380/compound\r\n`;

    assert.equal(
      withDatabase(before, 'compound_wt_x'),
      before.replace('5433/compound\r', '5433/compound_wt_x\r'),
    );
  });

  test('keeps a query string and quotes, and is a no-op when the database is already the target', () => {
    const quoted = `DATABASE_URL="${url}?sslmode=disable"\n`;
    const once = withDatabase(quoted, 'compound_wt_x');

    assert.equal(
      once,
      'DATABASE_URL="postgres://compound:pw@localhost:5433/compound_wt_x?sslmode=disable"\n',
    );
    assert.equal(withDatabase(once, 'compound_wt_x'), once);
  });

  test('fails clearly when there is no DATABASE_URL line', () => {
    assert.throws(() => withDatabase('POSTGRES_DB=compound\n', 'x'), /DATABASE_URL/);
  });

  test('readEnvValue and databaseOf read the value back', () => {
    assert.equal(
      databaseOf(
        readEnvValue(withDatabase(`DATABASE_URL=${url}\r\n`, 'compound_wt_x'), 'DATABASE_URL'),
      ),
      'compound_wt_x',
    );
  });
});

describe('stale databases for prune', () => {
  const live = worktreePathsFrom(
    'worktree C:/Users/p/whealthy\nHEAD abc\nbranch refs/heads/main\n\nworktree C:/Users/p/whealthy-58-routines\nHEAD def\ndetached\n',
  );

  test('a database whose comment path is not a listed worktree is stale, whatever its slashes and case', () => {
    const found = staleDatabases(
      [
        { name: 'compound_wt_a', comment: 'c:\\users\\P\\Whealthy-58-Routines' },
        { name: 'compound_wt_b', comment: 'C:/Users/p/whealthy-gone' },
        { name: 'compound_wt_c', comment: 'C:/Users/p/whealthy-58-routines-2' },
      ],
      live,
    );

    assert.deepEqual(
      found.map((row) => row.name),
      ['compound_wt_b', 'compound_wt_c'],
    );
  });

  test('a database with no comment is never reported stale', () => {
    assert.deepEqual(staleDatabases([{ name: 'compound_wt_a', comment: null }], live), []);
  });
});

// The stack's DATABASE_URL, read the way the server tests read it: .env.example, then .env over it.
function stackDatabaseUrl() {
  const root = resolve(here, '..');
  let url;

  for (const file of ['.env.example', '.env']) {
    if (existsSync(join(root, file)))
      url = readEnvValue(readFileSync(join(root, file), 'utf8'), 'DATABASE_URL') ?? url;
  }

  return url;
}

describe('commands against the local stack', () => {
  test('create, reset and drop work in a linked worktree, refuse in the main checkout, and never touch the shared database', async () => {
    const sandbox = resolve(mkdtempSync(join(tmpdir(), 'wtdb-')));
    const main = join(sandbox, 'main');
    const linked = join(sandbox, 'Linked-Test');

    const git = (cwd, ...args) =>
      execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

    const url = stackDatabaseUrl();
    const envText = `POSTGRES_DB=compound\nDATABASE_URL=${url}\nOTHER=1\n`;

    const run = (cwd, ...args) =>
      spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });

    dirs.push(sandbox);
    mkdirSync(main);
    git(main, 'init', '-q', '-b', 'main');
    git(
      main,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.test',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'init',
    );
    git(main, 'worktree', 'add', '-q', linked);
    writeFileSync(join(main, '.env'), envText);
    writeFileSync(join(linked, '.env'), envText);

    const name = 'compound_wt_linked_test';
    const urlFor = (database) => url.replace(/\/[^/]*$/, `/${database}`);
    const { Client } = createRequire(new URL('../apps/server/package.json', import.meta.url))('pg');
    const admin = new Client({ connectionString: url.replace(/\/[^/]*$/, '/postgres') });

    const info = async () =>
      (
        await admin.query(
          "select shobj_description(oid, 'pg_database') as comment from pg_database where datname = $1",
          [name],
        )
      ).rows[0];

    await admin.connect();

    try {
      await admin.query(`drop database if exists ${name} with (force)`);

      const refused = run(main, 'create');

      assert.notEqual(refused.status, 0);
      assert.match(refused.stderr, /main checkout/);
      assert.equal(readFileSync(join(main, '.env'), 'utf8'), envText);

      const created = run(linked, 'create');

      assert.equal(created.status, 0, created.stderr);
      assert.equal(readFileSync(join(linked, '.env'), 'utf8'), withDatabase(envText, name));
      assert.equal(
        resolve((await info()).comment),
        resolve(git(linked, 'rev-parse', '--show-toplevel').trim()),
      );

      const again = run(linked, 'create');

      assert.equal(again.status, 0, again.stderr);
      assert.match(again.stdout, /already existed.*already pointed/);

      const probe = new Client({ connectionString: urlFor(name) });

      await probe.connect();
      await probe.query('create table marker (id int)');
      await probe.end();

      assert.equal(run(linked, 'reset').status, 0);

      const after = new Client({ connectionString: urlFor(name) });

      await after.connect();

      const tables = await after.query(
        "select count(*)::int as n from pg_tables where tablename = 'marker'",
      );

      await after.end();
      assert.equal(tables.rows[0].n, 0);
      assert.ok((await info()).comment.length > 0);

      const dropped = run(linked, 'drop');

      assert.equal(dropped.status, 0, dropped.stderr);
      assert.equal(await info(), undefined);
      assert.equal(
        readFileSync(join(linked, '.env'), 'utf8'),
        envText.replace(/\/[^/\n]*\nOTHER/, '/compound\nOTHER'),
      );
    } finally {
      await admin.query(`drop database if exists ${name} with (force)`);
      await admin.end();
    }
  });
});
