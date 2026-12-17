import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SYNC_KIND_ROUTINE, type UserId } from '@compound/contracts';

import { withUser } from '../identity/profileStore.ts';
import { startIdentity } from '../identity/testkit.ts';
import { uuidv7 } from '../identity/uuidv7.ts';
import { pullAll, routine, routineChange, signedInPerson, upload } from './testkit.ts';

const TABLES = ['routines', 'routine_days', 'routine_day_exercises'];

async function twoPeopleWithRoutines(t: Parameters<typeof startIdentity>[0]) {
  const identity = await startIdentity(t);
  const ada = await signedInPerson(identity);
  const grace = await signedInPerson(identity);
  const adaRoutine = uuidv7();
  const adaBody = routine('Ada lifts', [{ name: 'Push', exercises: [['Pushups', 3, 10]] }]);

  await upload(identity, ada.headers, [routineChange(adaRoutine, adaBody)]);
  await upload(identity, grace.headers, [
    routineChange(
      uuidv7(),
      routine('Grace lifts', [{ name: 'Pull', exercises: [['Pullups', 4, 6]] }]),
    ),
  ]);

  const adaDay = adaBody.days[0]?.id ?? '';

  return { identity, ada, grace, adaRoutine, adaDay };
}

/** Ada's routine row counts and names, read through her own RLS session so the check works under non-superuser owners too. */
async function adasState(identity: Awaited<ReturnType<typeof startIdentity>>, adaId: UserId) {
  return withUser(identity.connections.apiPool, adaId, async (query) => {
    const counts = [];

    for (const table of TABLES) {
      counts.push(
        Number(
          (await query(`select count(*) as n from ${table} where user_id = $1`, [adaId])).rows[0]
            ?.n,
        ),
      );
    }

    const names = (await query('select name from routines where user_id = $1', [adaId])).rows.map(
      (row) => String(row.name),
    );

    return { counts, names };
  });
}

test("a download sends only the signed-in person's own routines, whatever cursor they send", async (t) => {
  const { identity, ada, grace, adaRoutine } = await twoPeopleWithRoutines(t);

  const graceRoutine = (
    await pullAll(identity, grace.headers, { kind: SYNC_KIND_ROUTINE })
  ).items.map((item) => item.itemId);

  const adaDownload = await pullAll(identity, ada.headers, { kind: SYNC_KIND_ROUTINE });

  const graceFromStart = await pullAll(identity, grace.headers, {
    kind: SYNC_KIND_ROUTINE,
    after: `0.${'0'.repeat(8)}-0000-7000-8000-${'0'.repeat(12)}`,
  });

  const graceAfterAdasCursor = await pullAll(identity, grace.headers, {
    kind: SYNC_KIND_ROUTINE,
    after: `0.${adaRoutine}`,
  });

  assert.deepEqual(
    adaDownload.items.map((item) => item.itemId),
    [adaRoutine],
  );
  assert.equal(graceRoutine.length, 1);
  assert.deepEqual(
    graceFromStart.items.map((item) => item.itemId),
    graceRoutine,
  );
  assert.ok(graceAfterAdasCursor.items.every((item) => item.itemId !== adaRoutine));
});

test("uploading under another person's routine id stores a routine of one's own: each person downloads only their own under that id", async (t) => {
  const { identity, ada, grace, adaRoutine } = await twoPeopleWithRoutines(t);
  const before = await pullAll(identity, ada.headers, { kind: SYNC_KIND_ROUTINE });
  const gracesCopy = routine('Taken', [{ name: 'Mine', exercises: [] }]);

  const overwrite = await upload(identity, grace.headers, [
    routineChange(adaRoutine, gracesCopy, Date.now()),
  ]);

  const graceDownload = await pullAll(identity, grace.headers, { kind: SYNC_KIND_ROUTINE });

  assert.deepEqual(
    overwrite.json<{ results: { outcome: string }[] }>().results.map(({ outcome }) => outcome),
    ['applied'],
  );
  assert.deepEqual(
    (await pullAll(identity, ada.headers, { kind: SYNC_KIND_ROUTINE })).items,
    before.items,
  );
  assert.deepEqual(
    graceDownload.items.filter((item) => item.itemId === adaRoutine).map((item) => item.body),
    [gracesCopy],
  );
});

test("with the app's own user filter removed, row-level security shows and changes only the person's own routine rows", async (t) => {
  const { identity, ada, grace } = await twoPeopleWithRoutines(t);
  const { apiPool } = identity.connections;
  const adaBefore = await adasState(identity, ada.userId);

  for (const table of TABLES) {
    const owners = await withUser(apiPool, grace.userId, (query) =>
      query(`select distinct user_id from ${table}`),
    );

    assert.deepEqual(owners.rows, [{ user_id: grace.userId }], table);
  }

  const renamed = await withUser(apiPool, grace.userId, (query) =>
    query("update routines set name = 'Renamed'"),
  );

  const deletedDays = await withUser(apiPool, grace.userId, (query) =>
    query('delete from routine_days'),
  );

  assert.equal(renamed.rowCount, 1);
  assert.equal(deletedDays.rowCount, 1);
  assert.deepEqual(adaBefore, { counts: [1, 1, 1], names: ['Ada lifts'] });
  assert.deepEqual(await adasState(identity, ada.userId), adaBefore);
});

test("row-level security refuses rows carrying another person's id, and a routine can't be moved to them", async (t) => {
  const { identity, ada, grace } = await twoPeopleWithRoutines(t);
  const { apiPool } = identity.connections;

  const asGrace = (sql: string, params: unknown[] = []) =>
    withUser(apiPool, grace.userId, (query) => query(sql, params));

  const graceDay = (await asGrace('select id, routine_id from routine_days')).rows[0];

  await assert.rejects(
    asGrace("insert into routines (user_id, id, name) values ($1, $2, 'Planted')", [
      ada.userId,
      uuidv7(),
    ]),
    /row-level security/,
  );
  await assert.rejects(
    asGrace(
      "insert into routine_days (user_id, routine_id, id, position, name) values ($1, $2, $3, 9, 'Planted')",
      [ada.userId, graceDay?.routine_id, uuidv7()],
    ),
    /row-level security/,
  );
  await assert.rejects(
    asGrace(
      "insert into routine_day_exercises (user_id, routine_day_id, id, position, exercise_id, target_sets, target_reps) values ($1, $2, $3, 9, 'Pushups', 1, 1)",
      [ada.userId, graceDay?.id, uuidv7()],
    ),
    /row-level security/,
  );
  await assert.rejects(
    asGrace('update routines set user_id = $1', [ada.userId]),
    /row-level security/,
  );
});

test("a day or exercise can't be attached to another person's routine or day, because both reference their parent under their own person", async (t) => {
  const { identity, ada, grace, adaRoutine, adaDay } = await twoPeopleWithRoutines(t);

  await assert.rejects(
    withUser(identity.connections.apiPool, grace.userId, (query) =>
      query(
        "insert into routine_days (user_id, routine_id, id, position, name) values ($1, $2, $3, 9, 'Sneaky')",
        [grace.userId, adaRoutine, uuidv7()],
      ),
    ),
    /foreign key/,
  );
  await assert.rejects(
    withUser(identity.connections.apiPool, grace.userId, (query) =>
      query(
        "insert into routine_day_exercises (user_id, routine_day_id, id, position, exercise_id, target_sets, target_reps) values ($1, $2, $3, 9, 'Pushups', 1, 1)",
        [grace.userId, adaDay, uuidv7()],
      ),
    ),
    /foreign key/,
  );
  assert.deepEqual((await adasState(identity, ada.userId)).counts, [1, 1, 1]);
});

test('a query that never says who is asking sees no routines', async (t) => {
  const { identity } = await twoPeopleWithRoutines(t);
  const client = await identity.connections.apiPool.connect();

  try {
    await client.query('begin; set local role compound_api');

    for (const table of TABLES) {
      assert.equal((await client.query(`select 1 from ${table}`)).rowCount, 0, table);
    }
  } finally {
    await client.query('rollback');
    client.release();
  }
});

test('the api role can update only routines, and delete only the days a replaced routine drops', async (t) => {
  const identity = await startIdentity(t);

  const can = async (table: string, privilege: string) =>
    (
      await identity.connections.pool.query<{ allowed: boolean }>(
        'select has_table_privilege($1, $2, $3) as allowed',
        ['compound_api', table, privilege],
      )
    ).rows[0]?.allowed;

  assert.deepEqual(await Promise.all(TABLES.map((table) => can(table, 'delete'))), [
    false,
    true,
    false,
  ]);
  assert.deepEqual(await Promise.all(TABLES.map((table) => can(table, 'update'))), [
    true,
    false,
    false,
  ]);
});
