import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { HealthUpload } from '@compound/contracts';
import fc from 'fast-check';

import { withUser } from '../identity/profileStore.ts';
import { startIdentity } from '../identity/testkit.ts';
import { signedInPerson } from '../workouts/testkit.ts';
import {
  measuredSample,
  sendUpload,
  sleepSample,
  storedHealth,
  syncTimes,
  WATCH,
} from './testkit.ts';

const MINUTE = 60_000;
const at = (hour: number, minute = 0) => Date.UTC(2026, 11, 28, hour, minute);

async function startWithPerson(t: Parameters<typeof startIdentity>[0]) {
  const identity = await startIdentity(t);
  const { headers, userId } = await signedInPerson(identity);

  return {
    identity,
    userId,
    send: async (upload: Parameters<typeof sendUpload>[2]) => {
      const response = await sendUpload(identity, headers, upload);

      assert.equal(response.statusCode, 200, response.body);
    },
    attempt: (upload: Parameters<typeof sendUpload>[2]) => sendUpload(identity, headers, upload),
    stored: () => storedHealth(identity, userId),
  };
}

test('samples are stored under the UTC day they start on, with their source and when the phone read them', async (t) => {
  const { send, stored } = await startWithPerson(t);
  const beforeMidnight = sleepSample(at(0) - 1);
  const afterMidnight = sleepSample(at(0));
  const resting = measuredSample(at(0), 58);

  await send({
    readAt: at(7),
    sleep: { samples: [beforeMidnight, afterMidnight], deleted: [] },
    resting_heart_rate: { samples: [resting], deleted: [] },
  });

  const { days } = await stored();

  assert.deepEqual(days, [
    {
      day: '2026-12-27',
      type: 'sleep',
      samples: {
        [beforeMidnight.id]: {
          start: at(0) - 1,
          end: at(0) - 1 + 30 * MINUTE,
          source: WATCH,
          stage: 'core',
          readAt: at(7),
        },
      },
    },
    {
      day: '2026-12-28',
      type: 'resting_heart_rate',
      samples: {
        [resting.id]: { start: at(0), end: at(0), source: WATCH, value: 58, readAt: at(7) },
      },
    },
    {
      day: '2026-12-28',
      type: 'sleep',
      samples: {
        [afterMidnight.id]: {
          start: at(0),
          end: at(0) + 30 * MINUTE,
          source: WATCH,
          stage: 'core',
          readAt: at(7),
        },
      },
    },
  ]);
});

test('sending an upload again changes nothing and marks no day for another rebuild', async (t) => {
  const { send, stored } = await startWithPerson(t);

  const upload = {
    readAt: at(7),
    sleep: { samples: [sleepSample(at(1))], deleted: [randomUUID()] },
    steps: { days: [{ utcDay: '2026-12-28', hours: { '6': 420 } }] },
  };

  await send(upload);

  const first = await stored();

  await send(upload);

  assert.deepEqual(await stored(), first);
  assert.deepEqual(first.pending, [{ day: '2026-12-28', generation: 1 }]);
});

test('a sample read a second time keeps the time it was first read', async (t) => {
  const { send, stored } = await startWithPerson(t);
  const sample = sleepSample(at(1));
  const later = sleepSample(at(2));

  await send({ readAt: at(7), sleep: { samples: [sample], deleted: [] } });
  await send({ readAt: at(9), sleep: { samples: [sample, later], deleted: [] } });

  const [day] = (await stored()).days;

  assert.partialDeepStrictEqual(day?.samples, {
    [sample.id]: { readAt: at(7) },
    [later.id]: { readAt: at(9) },
  });
});

test('a deleted sample is removed, and an older upload arriving late does not bring it back', async (t) => {
  const { send, stored } = await startWithPerson(t);
  const kept = sleepSample(at(2));
  const removed = sleepSample(at(1));
  const original = { readAt: at(7), sleep: { samples: [removed, kept], deleted: [] } };

  await send(original);
  // Apple Health's own ids are in capitals.
  await send({ readAt: at(8), sleep: { samples: [], deleted: [removed.id.toUpperCase()] } });
  await send(original);

  const { days, pending } = await stored();

  assert.deepEqual(
    days.map(({ samples }) => Object.keys(samples)),
    [[kept.id]],
  );
  assert.deepEqual(pending, [{ day: '2026-12-28', generation: 2 }]);
});

test('a sample deleted in the same upload that brings it is never stored, then or later', async (t) => {
  const { send, stored } = await startWithPerson(t);
  const sample = sleepSample(at(1));

  await send({ readAt: at(7), sleep: { samples: [sample], deleted: [sample.id] } });
  await send({ readAt: at(8), sleep: { samples: [sample], deleted: [] } });

  assert.deepEqual(await stored(), {
    days: [],
    pending: [],
    status: [{ type: 'sleep', last_read_at: new Date(at(8)), last_data_at: null }],
  });
});

test('any order and repetition of uploads leaves exactly the samples that were never deleted', async (t) => {
  const { send, stored } = await startWithPerson(t);

  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.record({ added: fc.boolean(), deleted: fc.boolean() }), {
        minLength: 1,
        maxLength: 6,
      }),
      fc.infiniteStream(fc.nat()),
      async (plan, picks) => {
        const samples = plan.map((step) => ({ ...step, sample: sleepSample(at(1)) }));

        const uploads = samples.flatMap(({ added, deleted, sample }, index) => [
          ...(added ? [{ readAt: at(7, index), sleep: { samples: [sample], deleted: [] } }] : []),
          ...(deleted
            ? [{ readAt: at(8, index), sleep: { samples: [], deleted: [sample.id] } }]
            : []),
        ]);

        const shuffled = [...uploads, ...uploads]
          .map((upload) => ({ upload, place: picks.next().value }))
          .sort((a, b) => a.place - b.place);

        for (const { upload } of shuffled) {
          await send(upload);
        }

        const held = new Set(
          (await stored()).days.flatMap(({ samples: byId }) => Object.keys(byId)),
        );

        for (const { added, deleted, sample } of samples) {
          assert.equal(held.has(sample.id), added && !deleted);
        }
      },
    ),
    { numRuns: 15 },
  );
});

test('a deletion and the upload of its sample arriving together never leave the sample behind', async (t) => {
  const { send, stored } = await startWithPerson(t);

  for (let round = 0; round < 25; round += 1) {
    const sample = sleepSample(at(1));

    await Promise.all([
      send({ readAt: at(8), sleep: { samples: [], deleted: [sample.id] } }),
      send({ readAt: at(7), sleep: { samples: [sample], deleted: [] } }),
    ]);
  }

  assert.deepEqual(
    (await stored()).days.flatMap(({ samples: byId }) => Object.keys(byId)),
    [],
  );
});

test('a later read replaces the whole day of steps, and clears it when every step was deleted', async (t) => {
  const { send, stored } = await startWithPerson(t);
  const steps = (hours: Record<string, number>) => ({ days: [{ utcDay: '2026-12-28', hours }] });

  await send({ readAt: at(9), steps: steps({ '7': 300, '8': 512 }) });
  await send({ readAt: at(10), steps: steps({ '8': 400 }) });

  const replaced = await stored();

  await send({ readAt: at(11), steps: steps({}) });

  const cleared = await stored();

  assert.deepEqual(replaced.days[0]?.samples, { '8': 400 });
  assert.deepEqual(cleared.days[0]?.samples, {});
  assert.deepEqual(cleared.pending, [{ day: '2026-12-28', generation: 3 }]);
});

test('retrying an older upload never brings back old steps, even from a phone whose clock runs ahead', async (t) => {
  const { send, stored } = await startWithPerson(t);
  const ahead = Date.now() + 60 * MINUTE;

  const older = {
    readAt: ahead,
    steps: { days: [{ utcDay: '2026-12-28', hours: { '8': 512 } }] },
  };

  await send(older);
  await send({
    readAt: ahead + 1,
    steps: { days: [{ utcDay: '2026-12-28', hours: { '8': 400 } }] },
  });
  await send(older);

  const { days, pending } = await stored();

  assert.deepEqual(days[0]?.samples, { '8': 400 });
  assert.deepEqual(pending, [{ day: '2026-12-28', generation: 2 }]);
});

test('reading the same steps again marks no day for a rebuild', async (t) => {
  const { send, stored } = await startWithPerson(t);
  const steps = { days: [{ utcDay: '2026-12-28', hours: { '8': 512 } }] };

  await send({ readAt: at(9), steps });
  await send({ readAt: at(10), steps });

  assert.deepEqual((await stored()).pending, [{ day: '2026-12-28', generation: 1 }]);
});

test('a newer read with the same steps still outranks an older one that arrives after it', async (t) => {
  const { send, stored } = await startWithPerson(t);

  const read = (hour: number, count: number) => ({
    readAt: at(hour),
    steps: { days: [{ utcDay: '2026-12-28', hours: { '8': count } }] },
  });

  await send(read(10, 100));
  await send(read(12, 100));
  await send(read(11, 200));

  const { days, pending } = await stored();

  assert.deepEqual(days[0]?.samples, { '8': 100 });
  assert.deepEqual(pending, [{ day: '2026-12-28', generation: 1 }]);
});

test('sync status keeps the types the phone could read, and when each last brought new data', async (t) => {
  const { send, stored } = await startWithPerson(t);

  const night = {
    readAt: at(7),
    sleep: { samples: [sleepSample(at(1))], deleted: [] },
    hrv: { samples: [], deleted: [] },
  };

  await send(night);
  await send({ readAt: at(9), sleep: { samples: [], deleted: [] } });
  await send(night);

  assert.deepEqual((await stored()).status, [
    { type: 'hrv', last_read_at: new Date(at(7)), last_data_at: null },
    { type: 'sleep', last_read_at: new Date(at(9)), last_data_at: new Date(at(7)) },
  ]);
});

test("a phone whose clock runs ahead can't put sync status in the future, and older news doesn't take it back", async (t) => {
  const { identity, userId, send } = await startWithPerson(t);

  await send({
    readAt: Date.now() + 60 * MINUTE,
    hrv: { samples: [measuredSample(at(1), 40)], deleted: [] },
  });

  const ahead = await syncTimes(identity, userId, 'hrv');

  await send({ readAt: at(7), hrv: { samples: [measuredSample(at(2), 45)], deleted: [] } });

  const older = await syncTimes(identity, userId, 'hrv');

  assert.deepEqual(
    [ahead.last_read_at, ahead.last_data_at],
    [ahead.last_synced_at, ahead.last_synced_at],
  );
  assert.deepEqual(
    [older.last_read_at, older.last_data_at],
    [ahead.last_read_at, ahead.last_data_at],
  );
});

test('an upload whose last write fails stores none of it', async (t) => {
  const { identity, userId, send, attempt, stored } = await startWithPerson(t);
  const kept = sleepSample(at(1));
  const neverSent = sleepSample(at(2));

  await send({
    readAt: at(7),
    sleep: { samples: [kept], deleted: [] },
    steps: { days: [{ utcDay: '2026-12-28', hours: { '6': 420 } }] },
  });

  const before = await stored();

  // Sync status is written last. Another transaction holds its rows until Postgres gives up on the wait.
  const response = await withUser(identity.connections.apiPool, userId, async (query) => {
    await query('select 1 from health_sync_status for update');

    return attempt({
      readAt: at(8),
      sleep: { samples: [sleepSample(at(3))], deleted: [kept.id, neverSent.id] },
      steps: { days: [{ utcDay: '2026-12-28', hours: { '6': 1 } }] },
    });
  });

  const after = await stored();

  await send({ readAt: at(9), sleep: { samples: [neverSent], deleted: [] } });

  const sleep = (await stored()).days.find(({ type }) => type === 'sleep');

  assert.equal(response.statusCode, 500);
  assert.deepEqual(after, before);
  assert.deepEqual(Object.keys(sleep?.samples ?? {}).sort(), [kept.id, neverSent.id].sort());
});

test('an upload that repeats a sample or a day, or sends an hour as zero, is refused without detail and stores nothing', async (t) => {
  const { attempt, stored } = await startWithPerson(t);
  const sample = measuredSample(at(1), 40);
  const day = { utcDay: '2026-12-28', hours: { '8': 5 } };

  const refused = [
    { hrv: { samples: [sample, { ...sample, id: sample.id.toUpperCase() }], deleted: [] } },
    {
      hrv: { samples: [sample], deleted: [] },
      resting_heart_rate: { samples: [sample], deleted: [] },
    },
    { steps: { days: [day, day] } },
    { steps: { days: [{ ...day, hours: { '8': 0 } }] } },
    { steps: { days: [{ ...day, hours: { '24': 5 } }] } },
    { steps: { days: [{ ...day, hours: { '08': 5 } }] } },
  ];

  for (const upload of refused) {
    const response = await attempt({ readAt: at(7), ...upload });

    assert.equal(response.statusCode, 400, JSON.stringify(upload));
    assert.equal(response.json<{ message: string }>().message, 'The health upload is not valid');
  }

  assert.deepEqual(await stored(), { days: [], pending: [], status: [] });
});

test('a list over its limit is refused without checking what is in it', () => {
  const bad = (length: number) => Array.from({ length }, () => 'bad');

  const oversized = {
    sleep: { samples: bad(1001), deleted: [] },
    resting_heart_rate: { samples: bad(1001), deleted: [] },
    hrv: { samples: [], deleted: bad(5001) },
    steps: { days: bad(101) },
  };

  const tooManyHours = {
    days: [
      {
        utcDay: '2026-12-28',
        hours: Object.fromEntries(Array.from({ length: 25 }, (_, hour) => [`bad ${hour}`, 0])),
      },
    ],
  };

  const lists = HealthUpload.safeParse({ readAt: at(7), ...oversized });
  const hours = HealthUpload.safeParse({ readAt: at(7), steps: tooManyHours });

  assert.deepEqual(
    lists.error?.issues.map(({ path }) => path.join('.')),
    ['sleep.samples', 'resting_heart_rate.samples', 'hrv.deleted', 'steps.days'],
  );
  assert.deepEqual(
    hours.error?.issues.map(({ path }) => path.join('.')),
    ['steps.days.0.hours'],
  );
});

test('sync status answers when the last upload arrived, or null before the first', async (t) => {
  const identity = await startIdentity(t);
  const { headers } = await signedInPerson(identity);

  const ask = async () =>
    (await identity.client.inject({ method: 'GET', url: '/me/health/sync-status', headers })).json<{
      lastSyncedAt: number | null;
    }>().lastSyncedAt;

  const before = await ask();
  const sentAt = Date.now();

  await sendUpload(identity, headers, { readAt: at(7), sleep: { samples: [], deleted: [] } });

  const after = await ask();

  assert.equal(before, null);
  assert.ok(after !== null && Math.abs(after - sentAt) < MINUTE);
});

test('without a session, nothing can be uploaded or read, and the body is never looked at', async (t) => {
  const identity = await startIdentity(t);

  const upload = await identity.client.inject({
    method: 'POST',
    url: '/me/health/uploads',
    headers: { 'content-type': 'application/json' },
    payload: '{ not JSON',
  });

  const status = await identity.client.inject({ method: 'GET', url: '/me/health/sync-status' });

  assert.deepEqual([upload.statusCode, status.statusCode], [401, 401]);
});
