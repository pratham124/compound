import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SYNC_KIND_ROUTINE, type RoutineBody } from '@compound/contracts';
import fc from 'fast-check';

import { withUser } from '../identity/profileStore.ts';
import { startIdentity } from '../identity/testkit.ts';
import { uuidv7 } from '../identity/uuidv7.ts';
import { pullAll, routine, routineChange, signedInPerson, upload } from './testkit.ts';

type Identity = Awaited<ReturnType<typeof startIdentity>>;

/** The stored routine read back row by row, as `name`, then each day's name and its `exerciseId sets×reps` targets in order. */
async function stored(
  identity: Identity,
  userId: Parameters<typeof withUser>[1],
  routineId: string,
) {
  return withUser(identity.connections.apiPool, userId, async (query) => {
    const named = await query('select name from routines where id = $1', [routineId]);

    const days = await query(
      `select d.name, coalesce(string_agg(e.exercise_id || ' ' || e.target_sets || '×' || e.target_reps, ', ' order by e.position), '') as targets
         from routine_days d left join routine_day_exercises e on e.user_id = d.user_id and e.routine_day_id = d.id
        where d.routine_id = $1 group by d.id, d.name, d.position order by d.position`,
      [routineId],
    );

    const counts = await query(
      `select (select count(*) from routine_days where routine_id = $1)::int as days,
              (select count(*) from routine_day_exercises e join routine_days d on d.user_id = e.user_id and d.id = e.routine_day_id where d.routine_id = $1)::int as exercises`,
      [routineId],
    );

    return {
      name: named.rows[0]?.name,
      days: days.rows.map((row) => `${String(row.name)}: ${String(row.targets)}`),
      counts: counts.rows[0],
    };
  });
}

const pushPull = () =>
  routine('Push pull', [
    {
      name: 'Push',
      exercises: [
        ['Barbell_Bench_Press_-_Medium_Grip', 3, 8],
        ['Pushups', 2, 20],
      ],
    },
    { name: 'Pull', exercises: [['Pullups', 4, 6]] },
  ]);

test('an uploaded routine is stored with its days and targets in order, and downloads as it was uploaded', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const routineId = uuidv7();
  const body = pushPull();
  const change = routineChange(routineId, body);

  const response = await upload(identity, person.headers, [change]);

  assert.deepEqual(response.json(), { results: [{ key: change.key, outcome: 'applied' }] });
  assert.deepEqual(await stored(identity, person.userId, routineId), {
    name: 'Push pull',
    days: ['Push: Barbell_Bench_Press_-_Medium_Grip 3×8, Pushups 2×20', 'Pull: Pullups 4×6'],
    counts: { days: 2, exercises: 3 },
  });

  const download = await pullAll(identity, person.headers, { kind: SYNC_KIND_ROUTINE });

  assert.deepEqual(
    download.items.map((item) => [item.itemId, item.key, item.body]),
    [[routineId, change.key, body]],
  );
});

test('when a routine was made current is stored, comes back down, and is null for a phone that never says', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const currentId = uuidv7();
  const silentId = uuidv7();
  const madeCurrent = { ...pushPull(), currentSince: Date.UTC(2026, 11, 27, 9, 30, 15, 250) };
  const { currentSince: _unsent, ...silent } = pushPull();

  await upload(identity, person.headers, [
    routineChange(currentId, pushPull(), 1000),
    { ...routineChange(silentId, pushPull(), 1000), body: silent },
  ]);
  await upload(identity, person.headers, [routineChange(currentId, madeCurrent, 2000)]);

  const { items } = await pullAll(identity, person.headers, { kind: SYNC_KIND_ROUTINE });
  const byId = new Map(items.map((item) => [item.itemId, item.body]));

  assert.deepEqual(byId.get(currentId), madeCurrent);
  assert.deepEqual(byId.get(silentId), { ...silent, currentSince: null });
});

test('a day with no exercises yet is stored and comes back down empty', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const routineId = uuidv7();
  const body = routine('Fresh start', [{ name: 'Day 1', exercises: [] }]);

  const response = await upload(identity, person.headers, [routineChange(routineId, body)]);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(await stored(identity, person.userId, routineId), {
    name: 'Fresh start',
    days: ['Day 1: '],
    counts: { days: 1, exercises: 0 },
  });
  assert.deepEqual(
    (await pullAll(identity, person.headers, { kind: SYNC_KIND_ROUTINE })).items[0]?.body,
    body,
  );
});

test('replaying a routine upload stores each day and exercise once, and answers stale', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const routineId = uuidv7();
  const change = routineChange(routineId, pushPull());

  await upload(identity, person.headers, [change]);
  const replay = await upload(identity, person.headers, [change, change]);

  assert.deepEqual(
    replay.json<{ results: { outcome: string }[] }>().results.map(({ outcome }) => outcome),
    ['stale', 'stale'],
  );
  assert.deepEqual((await stored(identity, person.userId, routineId)).counts, {
    days: 2,
    exercises: 3,
  });
});

test('a later edit replaces the whole routine, dropping a removed day with its exercises, and an older edit changes nothing', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const routineId = uuidv7();
  const first = pushPull();
  const [push] = first.days;

  assert.ok(push !== undefined);

  const edited: RoutineBody = {
    name: 'Push only',
    currentSince: null,
    days: [
      {
        ...push,
        name: 'Push A',
        exercises: push.exercises.map((exercise) => ({ ...exercise, sets: 5 })),
      },
    ],
  };

  await upload(identity, person.headers, [routineChange(routineId, first, 1000)]);
  const newer = routineChange(routineId, edited, 3000);
  const older = routineChange(routineId, pushPull(), 2000);
  const answers = await upload(identity, person.headers, [newer, older]);

  const outcomes = new Map(
    answers
      .json<{ results: { key: string; outcome: string }[] }>()
      .results.map(({ key, outcome }) => [key, outcome]),
  );

  assert.deepEqual([outcomes.get(newer.key), outcomes.get(older.key)], ['applied', 'stale']);
  assert.deepEqual(await stored(identity, person.userId, routineId), {
    name: 'Push only',
    days: ['Push A: Barbell_Bench_Press_-_Medium_Grip 5×8, Pushups 5×20'],
    counts: { days: 1, exercises: 2 },
  });
});

test("uploading or editing one routine leaves another routine's days and exercises intact", async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const firstId = uuidv7();
  const secondId = uuidv7();
  const firstBody = pushPull();

  const secondBody = routine('Full body', [
    { name: 'Full A', exercises: [['Barbell_Squat', 3, 5]] },
  ]);

  const editedSecond = routine('Full body 2', [
    { name: 'Full B', exercises: [['Pushups', 4, 15]] },
  ]);

  await upload(identity, person.headers, [
    routineChange(firstId, firstBody, 1000),
    routineChange(secondId, secondBody, 1000),
  ]);
  await upload(identity, person.headers, [routineChange(secondId, editedSecond, 2000)]);

  assert.deepEqual(await stored(identity, person.userId, firstId), {
    name: 'Push pull',
    days: ['Push: Barbell_Bench_Press_-_Medium_Grip 3×8, Pushups 2×20', 'Pull: Pullups 4×6'],
    counts: { days: 2, exercises: 3 },
  });

  const downloaded = await pullAll(identity, person.headers, { kind: SYNC_KIND_ROUTINE });
  const byId = new Map(downloaded.items.map((item) => [item.itemId, item.body]));

  assert.deepEqual(byId.get(firstId), firstBody);
  assert.deepEqual(byId.get(secondId), editedSecond);
});

test('a routine body the kind refuses is rejected for its own data and stores nothing: repeated ids, a blank name, no days, or too many days', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const good = pushPull();
  const [push, pull] = good.days;

  assert.ok(push !== undefined && pull !== undefined);

  const bodies = [
    { ...good, days: [push, { ...pull, id: push.id }] },
    { ...good, name: '   ' },
    { ...good, days: [] },
    { ...good, days: Array.from({ length: 15 }, () => ({ ...push, id: uuidv7(), exercises: [] })) },
  ];

  const changes = bodies.map((body) => routineChange(uuidv7(), body));
  const response = await upload(identity, person.headers, changes);

  const results = new Map(
    response
      .json<{ results: { key: string; outcome: string; reason?: string }[] }>()
      .results.map(({ key, outcome, reason }) => [key, `${outcome} ${reason ?? ''}`]),
  );

  assert.deepEqual(
    changes.map((change) => results.get(change.key)),
    [
      'rejected invalid-body',
      'rejected invalid-body',
      'rejected invalid-body',
      'rejected too-large',
    ],
  );
  assert.deepEqual(
    (await pullAll(identity, person.headers, { kind: SYNC_KIND_ROUTINE })).items,
    [],
  );
});

test('a routine with a repeated exercise id or an exercise id matching a day id is rejected invalid-body, not conflict', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const good = pushPull();
  const [push, pull] = good.days;
  const [bench, pushups] = push?.exercises ?? [];
  const [pullups] = pull?.exercises ?? [];

  assert.ok(
    push !== undefined &&
      pull !== undefined &&
      bench !== undefined &&
      pushups !== undefined &&
      pullups !== undefined,
  );

  const bodies = [
    { ...good, days: [{ ...push, exercises: [bench, { ...pushups, id: bench.id }] }, pull] },
    { ...good, days: [push, { ...pull, exercises: [{ ...pullups, id: bench.id }] }] },
    { ...good, days: [{ ...push, exercises: [{ ...bench, id: push.id }] }, pull] },
  ];

  const changes = bodies.map((body) => routineChange(uuidv7(), body));
  const response = await upload(identity, person.headers, changes);

  const results = new Map(
    response
      .json<{ results: { key: string; outcome: string; reason?: string }[] }>()
      .results.map(({ key, outcome, reason }) => [key, `${outcome} ${reason ?? ''}`]),
  );

  assert.deepEqual(
    changes.map((change) => results.get(change.key)),
    ['rejected invalid-body', 'rejected invalid-body', 'rejected invalid-body'],
  );
  assert.deepEqual(
    (await pullAll(identity, person.headers, { kind: SYNC_KIND_ROUTINE })).items,
    [],
  );
});

test('padded routine and day names are trimmed at the boundary, and the database itself rejects blank names and empty exercise ids', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const routineId = uuidv7();
  const body = routine('  Push pull  ', [{ name: '  Push  ', exercises: [['Pushups', 3, 10]] }]);

  const response = await upload(identity, person.headers, [routineChange(routineId, body)]);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(await stored(identity, person.userId, routineId), {
    name: 'Push pull',
    days: ['Push: Pushups 3×10'],
    counts: { days: 1, exercises: 1 },
  });

  const [day] = body.days;

  assert.ok(day !== undefined);

  await assert.rejects(
    withUser(identity.connections.apiPool, person.userId, (query) =>
      query("insert into routines (user_id, id, name) values ($1, $2, '   ')", [
        person.userId,
        uuidv7(),
      ]),
    ),
    /check constraint/,
  );
  await assert.rejects(
    withUser(identity.connections.apiPool, person.userId, (query) =>
      query(
        "insert into routine_days (user_id, routine_id, id, position, name) values ($1, $2, $3, 9, '   ')",
        [person.userId, routineId, uuidv7()],
      ),
    ),
    /check constraint/,
  );
  await assert.rejects(
    withUser(identity.connections.apiPool, person.userId, (query) =>
      query(
        "insert into routine_day_exercises (user_id, routine_day_id, id, position, exercise_id, target_sets, target_reps) values ($1, $2, $3, 9, '', 1, 1)",
        [person.userId, day.id, uuidv7()],
      ),
    ),
    /check constraint/,
  );
});

test('a target of 999 reps is stored, and 1000 reps is rejected by the upload and by the database', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const highest = routine('High reps', [{ name: 'Day 1', exercises: [['Pushups', 10, 999]] }]);
  const tooHigh = routine('Too high', [{ name: 'Day 1', exercises: [['Pushups', 10, 1000]] }]);
  const highestId = uuidv7();
  const changes = [routineChange(highestId, highest), routineChange(uuidv7(), tooHigh)];

  const response = await upload(identity, person.headers, changes);

  const results = new Map(
    response
      .json<{ results: { key: string; outcome: string; reason?: string }[] }>()
      .results.map(({ key, outcome, reason }) => [key, `${outcome} ${reason ?? ''}`]),
  );

  assert.deepEqual(
    changes.map((change) => results.get(change.key)),
    ['applied ', 'rejected invalid-body'],
  );
  assert.deepEqual(await stored(identity, person.userId, highestId), {
    name: 'High reps',
    days: ['Day 1: Pushups 10×999'],
    counts: { days: 1, exercises: 1 },
  });

  const [day] = highest.days;

  assert.ok(day !== undefined);

  await assert.rejects(
    withUser(identity.connections.apiPool, person.userId, (query) =>
      query(
        "insert into routine_day_exercises (user_id, routine_day_id, id, position, exercise_id, target_sets, target_reps) values ($1, $2, $3, 9, 'Pushups', 1, 1000)",
        [person.userId, day.id, uuidv7()],
      ),
    ),
    /check constraint/,
  );
});

test("property: any order of a routine's edits, each sent any number of times, stores exactly the latest edit once", async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);

  await fc.assert(
    fc.asyncProperty(
      fc.array(
        fc.record({
          days: fc.integer({ min: 1, max: 3 }),
          exercises: fc.integer({ min: 0, max: 3 }),
          copies: fc.integer({ min: 1, max: 3 }),
        }),
        { minLength: 1, maxLength: 4 },
      ),
      fc.array(fc.integer(), { minLength: 12, maxLength: 12 }),
      async (edits, sortKeys) => {
        const routineId = uuidv7();

        const changes = edits.map((edit, index) =>
          routineChange(
            routineId,
            routine(
              `Edit ${index}`,
              Array.from({ length: edit.days }, (_, day) => ({
                name: `Day ${day + 1}`,
                exercises: Array.from({ length: edit.exercises }, (): [string, number, number] => [
                  'Pushups',
                  index + 1,
                  day + 1,
                ]),
              })),
            ),
            1000 + index,
          ),
        );

        const sent = changes.flatMap((change, index) =>
          Array.from({ length: edits[index]?.copies ?? 1 }, () => change),
        );

        const shuffled = sent
          .map((change, index) => ({ change, order: sortKeys[index] ?? 0 }))
          .sort((a, b) => a.order - b.order)
          .map(({ change }) => change);

        for (const change of shuffled) {
          await upload(identity, person.headers, [change]);
        }

        const latest = edits.length - 1;
        const last = edits[latest];

        assert.ok(last !== undefined);

        const result = await stored(identity, person.userId, routineId);

        assert.equal(result.name, `Edit ${latest}`);
        assert.deepEqual(result.counts, { days: last.days, exercises: last.days * last.exercises });
      },
    ),
    { numRuns: 15 },
  );
});
