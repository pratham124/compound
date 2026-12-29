import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SYNC_KIND_ROUTINE, SYNC_KIND_WORKOUT } from '@compound/contracts';
import fc from 'fast-check';

import { withUser } from '../identity/profileStore.ts';
import { startIdentity } from '../identity/testkit.ts';
import { uuidv7 } from '../identity/uuidv7.ts';
import {
  finishedWorkout,
  pullAll,
  signedInPerson,
  upload,
  workoutChange,
  type Change,
} from './testkit.ts';

type Identity = Awaited<ReturnType<typeof startIdentity>>;

type Person = Awaited<ReturnType<typeof signedInPerson>>;

const earlier = Date.UTC(2026, 10, 20, 18, 0);
const later = earlier + 60_000;

function deletion(itemId: string, changedAt: number, kind = SYNC_KIND_WORKOUT): Change {
  return { key: uuidv7(changedAt), kind, itemId, changedAt, body: null };
}

async function outcomes(identity: Identity, person: Person, changes: Change[]) {
  const response = await upload(identity, person.headers, changes);

  return response.json<{ results: { outcome: string }[] }>().results.map(({ outcome }) => outcome);
}

async function readStatus(identity: Identity, person: Person, workoutId: string) {
  const response = await identity.client.inject({
    method: 'GET',
    url: `/workouts/${workoutId}`,
    headers: person.headers,
  });

  return response.statusCode;
}

/** How many workouts, exercises and sets the server holds for the person, read straight from the tables. */
async function storedRows(identity: Identity, person: Person) {
  return withUser(identity.connections.apiPool, person.userId, async (query) => {
    const counts: (number | null)[] = [];

    for (const table of ['workouts', 'workout_exercises', 'workout_sets']) {
      counts.push((await query(`select 1 from ${table}`)).rowCount);
    }

    return counts;
  });
}

test('a deleted workout leaves no row on the server, nor do its exercises and sets, and comes down to other devices as a delete', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const workoutId = uuidv7();
  const kept = workoutChange(uuidv7(), finishedWorkout(), earlier);

  await upload(identity, person.headers, [
    workoutChange(workoutId, finishedWorkout(), earlier),
    kept,
  ]);

  const before = await pullAll(identity, person.headers, { kind: SYNC_KIND_WORKOUT });
  const deleted = deletion(workoutId, later);

  assert.deepEqual(await outcomes(identity, person, [deleted]), ['applied']);
  assert.equal(await readStatus(identity, person, workoutId), 404);
  assert.equal(await readStatus(identity, person, kept.itemId), 200);
  assert.deepEqual(await storedRows(identity, person), [1, 1, 1]);

  const after = await pullAll(identity, person.headers, {
    kind: SYNC_KIND_WORKOUT,
    after: before.cursor,
  });

  assert.deepEqual(after.items, [
    { itemId: workoutId, changedAt: later, key: deleted.key, body: null },
  ]);
});

test('a workout deleted before it was ever uploaded never appears when its first upload arrives late', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const workoutId = uuidv7();

  assert.deepEqual(await outcomes(identity, person, [deletion(workoutId, later)]), ['applied']);
  assert.deepEqual(
    await outcomes(identity, person, [workoutChange(workoutId, finishedWorkout(), earlier)]),
    ['stale'],
  );
  assert.equal(await readStatus(identity, person, workoutId), 404);
});

test("a delete of a kind that can't be deleted is refused as invalid", async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);

  const response = await upload(identity, person.headers, [
    deletion(uuidv7(), later, SYNC_KIND_ROUTINE),
  ]);

  assert.partialDeepStrictEqual(response.json(), {
    results: [{ outcome: 'rejected', reason: 'invalid-body' }],
  });
});

test('property: once a delete is uploaded the workout stays deleted, whatever edits come before or after it, in any order and however often', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);

  const change = fc.record({
    deletes: fc.boolean(),
    // Small, so an edit is often stamped later than a delete, or at the same moment.
    clock: fc.integer({ min: 0, max: 3 }),
    replays: fc.integer({ min: 0, max: 2 }),
  });

  await fc.assert(
    fc.asyncProperty(
      fc.array(change, { minLength: 1, maxLength: 6 }),
      fc.integer({ min: 1, max: 4 }),
      fc.infiniteStream(fc.nat()),
      async (planned, batchSize, ranks) => {
        const workoutId = uuidv7();

        const sends = planned
          .flatMap(({ deletes, clock, replays }) => {
            const made = deletes
              ? deletion(workoutId, earlier + clock)
              : workoutChange(workoutId, finishedWorkout(), earlier + clock);

            return Array.from({ length: replays + 1 }, () => ({
              change: made,
              rank: ranks.next().value,
            }));
          })
          .toSorted((a, b) => a.rank - b.rank)
          .map((send) => send.change);

        let deleted = false;

        for (let start = 0; start < sends.length; start += batchSize) {
          const batch = sends.slice(start, start + batchSize);

          await upload(identity, person.headers, batch);
          deleted ||= batch.some(({ body }) => body === null);
          assert.equal(await readStatus(identity, person, workoutId), deleted ? 404 : 200);
        }

        const { items } = await pullAll(identity, person.headers, { kind: SYNC_KIND_WORKOUT });
        const down = items.filter(({ itemId }) => itemId === workoutId);

        assert.deepEqual(
          down.map(({ body }) => body === null),
          [deleted],
        );
      },
    ),
    { numRuns: 25 },
  );
});
