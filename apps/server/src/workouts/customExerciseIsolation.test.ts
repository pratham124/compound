import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SYNC_KIND_CUSTOM_EXERCISE, type UserId } from '@compound/contracts';

import { withUser } from '../identity/profileStore.ts';
import { startIdentity } from '../identity/testkit.ts';
import { uuidv7 } from '../identity/uuidv7.ts';
import { customExerciseChange, pullAll, signedInPerson, upload } from './testkit.ts';

type Identity = Awaited<ReturnType<typeof startIdentity>>;

/** Ada and Grace each have one custom exercise, under the same id. */
async function twoPeopleWithOneId(t: Parameters<typeof startIdentity>[0]) {
  const identity = await startIdentity(t);
  const ada = await signedInPerson(identity);
  const grace = await signedInPerson(identity);
  const id = uuidv7();

  for (const [person, name] of [
    [ada, "Ada's twist"],
    [grace, "Grace's twist"],
  ] as const) {
    const change = customExerciseChange(id, { name });
    const response = await upload(identity, person.headers, [change]);

    // A test that expects to see nothing would otherwise pass because nothing was stored.
    assert.deepEqual(response.json(), { results: [{ key: change.key, outcome: 'applied' }] });
  }

  return { identity, ada, grace, id };
}

/** The names a person can see, with no filter of the app's own, so only row-level security limits them. */
async function namesSeenBy(identity: Identity, userId: UserId) {
  const { rows } = await withUser(identity.connections.apiPool, userId, (query) =>
    query('select name from custom_exercises'),
  );

  return rows.map((row) => String(row.name));
}

test("a person downloads only their own custom exercises, even when someone else's has the same id", async (t) => {
  const { identity, ada, grace, id } = await twoPeopleWithOneId(t);

  const downloaded = async (headers: { cookie: string }) =>
    (await pullAll(identity, headers, { kind: SYNC_KIND_CUSTOM_EXERCISE })).items.map((item) => [
      item.itemId,
      item.body,
    ]);

  assert.deepEqual(await downloaded(ada.headers), [
    [id, { name: "Ada's twist", primaryMuscle: 'abdominals', equipment: 'barbell' }],
  ]);
  assert.deepEqual(await downloaded(grace.headers), [
    [id, { name: "Grace's twist", primaryMuscle: 'abdominals', equipment: 'barbell' }],
  ]);
});

test("with the app's own user filter removed, row-level security shows and changes only the person's own custom exercises", async (t) => {
  const { identity, ada, grace } = await twoPeopleWithOneId(t);

  assert.deepEqual(await namesSeenBy(identity, grace.userId), ["Grace's twist"]);

  const renamed = await withUser(identity.connections.apiPool, grace.userId, (query) =>
    query("update custom_exercises set name = 'Renamed'"),
  );

  assert.equal(renamed.rowCount, 1);
  assert.deepEqual(await namesSeenBy(identity, ada.userId), ["Ada's twist"]);
});

test("row-level security refuses a custom exercise carrying another person's id, whether added or moved to them", async (t) => {
  const { identity, ada, grace } = await twoPeopleWithOneId(t);

  const asGrace = (sql: string, params: unknown[]) =>
    withUser(identity.connections.apiPool, grace.userId, (query) => query(sql, params));

  await assert.rejects(
    asGrace(
      "insert into custom_exercises (user_id, id, name, primary_muscle, equipment) values ($1, $2, 'Planted', 'chest', 'cable')",
      [ada.userId, uuidv7()],
    ),
    /row-level security/,
  );
  await assert.rejects(
    asGrace('update custom_exercises set user_id = $1, id = $2', [ada.userId, uuidv7()]),
    /row-level security/,
  );
});

test('a query that never says who is asking sees no custom exercises', async (t) => {
  const { identity } = await twoPeopleWithOneId(t);
  const client = await identity.connections.apiPool.connect();

  try {
    await client.query('begin; set local role compound_api');

    assert.equal((await client.query('select 1 from custom_exercises')).rowCount, 0);
  } finally {
    await client.query('rollback');
    client.release();
  }
});

test('the api role cannot delete custom exercises', async (t) => {
  const { identity, ada } = await twoPeopleWithOneId(t);

  await assert.rejects(
    withUser(identity.connections.apiPool, ada.userId, (query) =>
      query('delete from custom_exercises'),
    ),
    /permission denied/,
  );
});

test("deleting a person deletes their custom exercises and leaves everyone else's", async (t) => {
  const { identity, ada, grace } = await twoPeopleWithOneId(t);

  // Read as each person through withUser: an owner that isn't a superuser sees no rows here, before or after.
  assert.deepEqual(await namesSeenBy(identity, ada.userId), ["Ada's twist"]);

  await identity.connections.pool.query('delete from users where id = $1', [ada.userId]);

  assert.deepEqual(await namesSeenBy(identity, ada.userId), []);
  assert.deepEqual(await namesSeenBy(identity, grace.userId), ["Grace's twist"]);
});
