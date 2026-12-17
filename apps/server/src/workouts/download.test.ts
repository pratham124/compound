import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SYNC_BATCH_MAX_CHANGES, SYNC_KIND_WORKOUT, SYNC_PULL_PAGE_MAX } from '@compound/contracts';

import { startIdentity } from '../identity/testkit.ts';
import { uuidv7 } from '../identity/uuidv7.ts';
import {
  finishedWorkout,
  pull,
  pullAll,
  signedInPerson,
  upload,
  workoutChange,
  type WorkoutChange,
} from './testkit.ts';

function byItem(a: { itemId: string }, b: { itemId: string }) {
  return a.itemId.localeCompare(b.itemId);
}

test('a fresh install downloads every past workout, across pages, as it was stored', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);

  const changes: WorkoutChange[] = Array.from({ length: SYNC_PULL_PAGE_MAX + 5 }, (_, index) =>
    workoutChange(
      uuidv7(),
      finishedWorkout([{ reps: index + 1, weight: index === 0 ? null : 20 + index / 2 }]),
    ),
  );

  changes.push(workoutChange(uuidv7(), { ...finishedWorkout(), exercises: [] }));

  for (let start = 0; start < changes.length; start += SYNC_BATCH_MAX_CHANGES) {
    const response = await upload(
      identity,
      person.headers,
      changes.slice(start, start + SYNC_BATCH_MAX_CHANGES),
    );

    assert.equal(response.statusCode, 200);
  }

  const { items, pages } = await pullAll(identity, person.headers, { kind: SYNC_KIND_WORKOUT });

  assert.equal(pages, 2);
  assert.deepEqual(
    items.toSorted(byItem),
    changes
      .map(({ itemId, changedAt, key, body }) => ({ itemId, changedAt, key, body }))
      .toSorted(byItem),
  );
});

test("another device's edit comes down on the next download as the workout's newest version, and an older edit never does", async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const workoutId = uuidv7();
  const fromPhone = workoutChange(workoutId, finishedWorkout([{ reps: 5, weight: 100 }]), 1000);
  const tabletEdit = workoutChange(workoutId, finishedWorkout([{ reps: 6, weight: 100 }]), 2000);
  const olderTabletEdit = workoutChange(workoutId, finishedWorkout([{ reps: 1, weight: 1 }]), 1500);

  await upload(identity, person.headers, [fromPhone]);
  const first = await pullAll(identity, person.headers, { kind: SYNC_KIND_WORKOUT });

  await upload(identity, person.headers, [tabletEdit]);

  const second = await pullAll(identity, person.headers, {
    kind: SYNC_KIND_WORKOUT,
    after: first.cursor,
  });

  await upload(identity, person.headers, [olderTabletEdit]);

  const third = await pullAll(identity, person.headers, {
    kind: SYNC_KIND_WORKOUT,
    after: second.cursor,
  });

  assert.deepEqual(second.items, [
    { itemId: workoutId, changedAt: 2000, key: tabletEdit.key, body: tabletEdit.body },
  ]);
  assert.deepEqual(third.items, []);
});

test('a person with nothing stored downloads an empty page', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);

  const response = await pull(identity, person.headers, { kind: SYNC_KIND_WORKOUT });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { items: [], cursor: null, more: false });
});

test('a kind this server does not know yet, asked for by a newer app, downloads as an empty page from where it was', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const after = `3.${uuidv7()}`;

  const response = await pull(identity, person.headers, { kind: 'never-a-kind', after });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { items: [], cursor: after, more: false });
});

test('downloading needs a session', async (t) => {
  const identity = await startIdentity(t);

  const response = await pull(identity, {}, { kind: SYNC_KIND_WORKOUT });

  assert.equal(response.statusCode, 401);
});
