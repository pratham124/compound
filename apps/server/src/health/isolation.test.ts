import assert from 'node:assert/strict';
import { test } from 'node:test';

import { withUser } from '../identity/profileStore.ts';
import { startIdentity } from '../identity/testkit.ts';
import { signedInPerson } from '../workouts/testkit.ts';
import { sendUpload, sleepSample, storedHealth } from './testkit.ts';

const TABLES = [
  'health_day_samples',
  'health_deleted_samples',
  'health_pending_summary_days',
  'health_sync_status',
];

const START = Date.UTC(2026, 11, 28, 1);
const READ_AT = Date.UTC(2026, 11, 28, 7);

/** Both hold a sample with the same id, as two accounts used on one phone would. */
async function twoPeopleWithTheSameSample(t: Parameters<typeof startIdentity>[0]) {
  const identity = await startIdentity(t);
  const ada = await signedInPerson(identity);
  const grace = await signedInPerson(identity);
  const shared = sleepSample(START);

  for (const { headers } of [ada, grace]) {
    await sendUpload(identity, headers, {
      readAt: READ_AT,
      sleep: { samples: [shared], deleted: [sleepSample(START).id] },
    });
  }

  return { identity, ada, grace, shared };
}

test("deleting a sample leaves another person's copy, and their status and pending days, alone", async (t) => {
  const { identity, ada, grace, shared } = await twoPeopleWithTheSameSample(t);
  const before = await storedHealth(identity, ada.userId);

  await sendUpload(identity, grace.headers, {
    readAt: READ_AT + 1,
    sleep: { samples: [], deleted: [shared.id] },
  });

  assert.deepEqual(await storedHealth(identity, ada.userId), before);
  assert.deepEqual((await storedHealth(identity, grace.userId)).days[0]?.samples, {});
});

test("with the app's own user filter removed, row-level security still shows and accepts only the person's own health rows", async (t) => {
  const { identity, ada, grace } = await twoPeopleWithTheSameSample(t);
  const { apiPool } = identity.connections;

  const inserts = [
    "insert into health_day_samples values ($1, '2026-01-01', 'sleep', '{}', now())",
    'insert into health_deleted_samples values ($1, gen_random_uuid())',
    "insert into health_pending_summary_days (user_id, utc_day) values ($1, '2026-01-01')",
    "insert into health_sync_status values ($1, 'steps', now(), now(), null)",
  ];

  for (const table of TABLES) {
    const owners = await withUser(apiPool, grace.userId, (query) =>
      query(`select distinct user_id from ${table}`),
    );

    assert.deepEqual(owners.rows, [{ user_id: grace.userId }], table);
  }

  for (const insert of inserts) {
    await assert.rejects(
      withUser(apiPool, grace.userId, (query) => query(insert, [ada.userId])),
      /row-level security/,
      insert,
    );
  }

  const updated = await withUser(apiPool, grace.userId, (query) =>
    query("update health_day_samples set samples = '{}'"),
  );

  assert.equal(updated.rowCount, 1);
});

test('a query that never says who is asking sees no health rows', async (t) => {
  const { identity } = await twoPeopleWithTheSameSample(t);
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

test('the api role can delete from none of the health tables', async (t) => {
  const identity = await startIdentity(t);

  for (const table of TABLES) {
    const { rows } = await identity.connections.pool.query(
      "select has_table_privilege('compound_api', $1, 'delete') as allowed",
      [table],
    );

    assert.deepEqual(rows, [{ allowed: false }], table);
  }
});
