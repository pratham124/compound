import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  SYNC_BATCH_MAX_CHANGES,
  SYNC_KIND_WORKOUT,
  SYNC_PULL_PAGE_MAX,
  SyncChange,
  SyncPullPage,
} from '@compound/contracts';
import pg from 'pg';
import { z } from 'zod';

import { SYNC_KINDS } from '../app.ts';
import { withUser } from '../identity/profileStore.ts';
import { startIdentity } from '../identity/testkit.ts';
import { uuidv7 } from '../identity/uuidv7.ts';
import {
  finishedWorkout,
  pull,
  pullAll,
  signedInPerson,
  upload,
  workoutChange,
} from '../workouts/testkit.ts';
import { applyChanges } from './applyChanges.ts';
import { defineSyncKind } from './kinds.ts';
import { pullChanges, type SyncPullLog } from './pullChanges.ts';

// A test-only kind whose write can be held open: the transaction stays uncommitted until the test lets it go.
function heldKind() {
  const holds = new Map<string, { claimed: () => void; release: Promise<void> }>();

  const kind = defineSyncKind({
    kind: 'held',
    body: z.object({ hold: z.string() }),
    write: async (_query, { body }) => {
      const hold = holds.get(body.hold);

      hold?.claimed();
      await hold?.release;
    },
    storedBody: "json_build_object('hold', '')",
  });

  function hold(name: string) {
    let claimed = () => {};
    let release = () => {};

    const isClaimed = new Promise<void>((resolve) => {
      claimed = resolve;
    });

    const released = new Promise<void>((resolve) => {
      release = resolve;
    });

    holds.set(name, { claimed, release: released });

    return { isClaimed, release };
  }

  return { kind, hold };
}

test('a download never skips a change that was still being uploaded when it ran, even when a later upload finishes first', async (t) => {
  const held = heldKind();
  const identity = await startIdentity(t, { syncKinds: [...SYNC_KINDS, held.kind] });
  const person = await signedInPerson(identity);
  // The held upload's item sorts first, so a download that has seen the other one has moved past it.
  const [one, other] = [uuidv7(), uuidv7()];
  const [first, second] = one < other ? [one, other] : [other, one];
  const slow = held.hold('slow');

  const change = (itemId: string, hold: string) => ({
    key: uuidv7(),
    kind: 'held',
    itemId,
    changedAt: Date.now(),
    body: { hold },
  });

  const slowUpload = upload(identity, person.headers, [change(first, 'slow')]);

  await slow.isClaimed;

  const fastUpload = upload(identity, person.headers, [change(second, 'none')]);

  // Either the second upload finishes (nothing orders it behind the first), or it is seen waiting for the first.
  await Promise.race([fastUpload, waitingForAnotherUpload(identity, person.userId)]);

  const during = SyncPullPage.parse(
    (await pull(identity, person.headers, { kind: 'held' })).json(),
  );

  slow.release();
  await Promise.all([slowUpload, fastUpload]);

  const after = SyncPullPage.parse(
    (
      await pull(
        identity,
        person.headers,
        during.cursor === null ? { kind: 'held' } : { kind: 'held', after: during.cursor },
      )
    ).json(),
  );

  assert.deepEqual(
    new Set([...during.items, ...after.items].map((item) => item.itemId)),
    new Set([first, second]),
  );
});

test('under a repeatable read default, an upload that waited for the lock still numbers above the one before it, so a download never skips it', async (t) => {
  const held = heldKind();
  const identity = await startIdentity(t, { syncKinds: [...SYNC_KINDS, held.kind] });
  const person = await signedInPerson(identity);

  // As an RDS parameter group or ALTER ROLE could set it. Built like the app's api pool, which pipelines.
  const pool = new pg.Pool({
    connectionString: identity.config.databaseUrl,
    pipeline: true,
    max: 4,
    options: '-c default_transaction_isolation=repeatable\\ read',
  });

  pool.on('error', () => {});
  t.after(() => pool.end());

  const kinds = new Map([[held.kind.kind, held.kind]]);
  const log = { warn: () => {} };
  const [one, other] = [uuidv7(), uuidv7()];
  // The first upload's item sorts last, so a download that has seen it has moved past the second one's item.
  const [second, first] = one < other ? [one, other] : [other, one];
  const firstHold = held.hold('first');
  const secondHold = held.hold('second');

  const change = (itemId: string, hold: string) =>
    SyncChange.parse({
      key: uuidv7(),
      kind: 'held',
      itemId,
      changedAt: Date.now(),
      body: { hold },
    });

  const firstUpload = applyChanges({
    pool,
    userId: person.userId,
    kinds,
    log,
    changes: [change(first, 'first')],
  });

  await firstHold.isClaimed;

  const secondUpload = applyChanges({
    pool,
    userId: person.userId,
    kinds,
    log,
    changes: [change(second, 'second')],
  });

  await waitingForAnotherUpload(identity, person.userId);
  firstHold.release();
  await firstUpload;
  await secondHold.isClaimed;

  const during = await pullChanges({
    pool,
    userId: person.userId,
    kind: held.kind,
    after: undefined,
    log,
  });

  secondHold.release();
  await secondUpload;

  const after = await pullChanges({
    pool,
    userId: person.userId,
    kind: held.kind,
    after: during.cursor ?? undefined,
    log,
  });

  assert.deepEqual(
    new Set([...during.items, ...after.items].map((item) => item.itemId)),
    new Set([first, second]),
  );
});

test("an item stored before its kind's schema tightened still comes down as stored, and the rest of the page with it", async (t) => {
  // Stands for a stored body that the kind's current schema refuses: the write keeps what was valid then, and the read
  // gives back a text longer than the schema now allows.
  const tightened = defineSyncKind({
    kind: 'tightened',
    body: z.object({ text: z.string().max(5) }),
    write: async () => {},
    storedBody: "json_build_object('text', 'longer than the schema allows now')",
  });

  const identity = await startIdentity(t, { syncKinds: [...SYNC_KINDS, tightened] });
  const person = await signedInPerson(identity);
  const itemIds = [uuidv7(), uuidv7()];

  await upload(
    identity,
    person.headers,
    itemIds.map((itemId) => ({
      key: uuidv7(),
      kind: 'tightened',
      itemId,
      changedAt: Date.now(),
      body: { text: 'short' },
    })),
  );
  const response = await pull(identity, person.headers, { kind: 'tightened' });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(
    new Map(SyncPullPage.parse(response.json()).items.map((item) => [item.itemId, item.body])),
    new Map(itemIds.map((itemId) => [itemId, { text: 'longer than the schema allows now' }])),
  );

  const logged: SyncPullLog[] = [];

  await pullChanges({
    pool: identity.connections.apiPool,
    userId: person.userId,
    kind: tightened,
    after: undefined,
    log: {
      warn: (fields) => {
        logged.push(fields);
      },
    },
  });

  assert.deepEqual(
    logged,
    itemIds.map(() => ({ event: 'sync_pull_unreadable', kind: 'tightened' })),
  );
});

test('workouts stored before migration 0005 (all seq = 0) download in full across more than one page', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);

  const changes = Array.from({ length: SYNC_PULL_PAGE_MAX + 5 }, (_, index) =>
    workoutChange(uuidv7(), finishedWorkout([{ reps: index + 1, weight: 50 }])),
  );

  for (let start = 0; start < changes.length; start += SYNC_BATCH_MAX_CHANGES) {
    const response = await upload(
      identity,
      person.headers,
      changes.slice(start, start + SYNC_BATCH_MAX_CHANGES),
    );

    assert.equal(response.statusCode, 200);
  }

  // Stands in for rows that existed before 0005_sync_pull.sql added seq with default 0.
  const updated = await withUser(identity.connections.apiPool, person.userId, (query) =>
    query('update sync_versions set seq = 0 where user_id = $1', [person.userId]),
  );

  assert.equal(updated.rowCount, changes.length);

  const { items, pages } = await pullAll(identity, person.headers, { kind: SYNC_KIND_WORKOUT });

  assert.equal(pages, 2);
  assert.equal(items.length, changes.length);
  assert.deepEqual(
    new Set(items.map((item) => item.itemId)),
    new Set(changes.map((change) => change.itemId)),
  );
});

async function waitingForAnotherUpload(
  identity: Awaited<ReturnType<typeof startIdentity>>,
  userId: string,
) {
  for (;;) {
    const waiting = await identity.connections.pool.query(
      "select 1 from pg_locks where locktype = 'advisory' and classid = 4190002 and objid = hashtext($1)::oid and objsubid = 2 and not granted",
      [userId],
    );

    if ((waiting.rowCount ?? 0) > 0) {
      return;
    }

    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
}
