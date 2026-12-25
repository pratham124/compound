import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CustomExerciseBody,
  EQUIPMENT,
  Exercise,
  PRIMARY_MUSCLES,
  SYNC_KIND_CUSTOM_EXERCISE,
  SYNC_KIND_WORKOUT,
  WorkoutBody,
  type UserId,
} from '@compound/contracts';
import fc from 'fast-check';

import { withUser } from '../identity/profileStore.ts';
import { startIdentity } from '../identity/testkit.ts';
import { uuidv7 } from '../identity/uuidv7.ts';
import {
  customExerciseChange,
  finishedWorkout,
  pullAll,
  signedInPerson,
  upload,
  workoutChange,
} from './testkit.ts';

type Identity = Awaited<ReturnType<typeof startIdentity>>;

async function stored(identity: Identity, userId: UserId) {
  const { rows } = await withUser(identity.connections.apiPool, userId, (query) =>
    query('select id, name, primary_muscle, equipment from custom_exercises order by id'),
  );

  return rows;
}

const outcomesOf = (response: Awaited<ReturnType<typeof upload>>) =>
  new Map(
    response
      .json<{ results: { key: string; outcome: string; reason?: string }[] }>()
      .results.map(({ key, outcome, reason }) => [
        key,
        reason === undefined ? outcome : `${outcome} ${reason}`,
      ]),
  );

test('an uploaded custom exercise is stored once however often it is sent, and downloads as it was uploaded', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const change = customExerciseChange(uuidv7());

  const first = await upload(identity, person.headers, [change]);
  const replay = await upload(identity, person.headers, [change]);

  assert.equal(outcomesOf(first).get(change.key), 'applied');
  assert.equal(outcomesOf(replay).get(change.key), 'stale');
  assert.deepEqual(await stored(identity, person.userId), [
    {
      id: change.itemId,
      name: 'Landmine twist',
      primary_muscle: 'abdominals',
      equipment: 'barbell',
    },
  ]);

  const download = await pullAll(identity, person.headers, { kind: SYNC_KIND_CUSTOM_EXERCISE });

  assert.deepEqual(
    download.items.map((item) => [item.itemId, item.key, item.body]),
    [[change.itemId, change.key, change.body]],
  );
});

test('a set uploaded before the custom exercise it was logged against still points at it once both have synced', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const exercise = customExerciseChange(uuidv7());
  const [squat] = finishedWorkout().exercises;

  assert.ok(squat !== undefined);

  const workout = workoutChange(uuidv7(), {
    ...finishedWorkout(),
    exercises: [{ ...squat, exerciseId: Exercise.shape.id.parse(exercise.itemId) }],
  });

  const workoutFirst = await upload(identity, person.headers, [workout]);
  const exerciseLater = await upload(identity, person.headers, [exercise]);

  assert.equal(outcomesOf(workoutFirst).get(workout.key), 'applied');
  assert.equal(outcomesOf(exerciseLater).get(exercise.key), 'applied');

  const workouts = await pullAll(identity, person.headers, { kind: SYNC_KIND_WORKOUT });
  const exercises = await pullAll(identity, person.headers, { kind: SYNC_KIND_CUSTOM_EXERCISE });
  const [logged] = WorkoutBody.parse(workouts.items[0]?.body).exercises;

  assert.equal(logged?.sets.length, 1);
  assert.deepEqual(
    exercises.items.map((item) => item.itemId),
    [logged?.exerciseId],
  );
});

test("property: any order of a custom exercise's edits, each sent any number of times, stores exactly the latest edit once", async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);

  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.integer({ min: 1, max: 3 }), { minLength: 1, maxLength: 4 }).chain((copies) =>
        fc
          .shuffledSubarray(
            copies.flatMap((count, edit) => Array.from({ length: count }, () => edit)),
            { minLength: copies.reduce((sum, count) => sum + count, 0) },
          )
          .map((order) => ({ edits: copies.length, order })),
      ),
      async ({ edits, order }) => {
        const itemId = uuidv7();

        const changes = Array.from({ length: edits }, (_, edit) =>
          customExerciseChange(
            itemId,
            {
              name: `Edit ${edit}`,
              primaryMuscle: PRIMARY_MUSCLES[edit] ?? 'abdominals',
              equipment: EQUIPMENT[edit] ?? 'other',
            },
            1000 + edit,
          ),
        );

        for (const edit of order) {
          const change = changes[edit];

          assert.ok(change !== undefined);
          await upload(identity, person.headers, [change]);
        }

        const rows = (await stored(identity, person.userId)).filter(({ id }) => id === itemId);

        assert.deepEqual(rows, [
          {
            id: itemId,
            name: `Edit ${edits - 1}`,
            primary_muscle: PRIMARY_MUSCLES[edits - 1],
            equipment: EQUIPMENT[edits - 1],
          },
        ]);
      },
    ),
    { numRuns: 15 },
  );
});

test('a name of 60 characters is stored and a longer one is refused, counting the spaces around it, and so is a muscle or equipment the catalogue lacks', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);

  const sent = [
    [customExerciseChange(uuidv7(), { name: 'a'.repeat(60) }), 'applied'],
    [customExerciseChange(uuidv7(), { name: 'a'.repeat(61) }), 'rejected invalid-body'],
    [customExerciseChange(uuidv7(), { name: ` ${'a'.repeat(60)}` }), 'rejected invalid-body'],
    [customExerciseChange(uuidv7(), { name: '   ' }), 'rejected invalid-body'],
    [
      {
        ...customExerciseChange(uuidv7()),
        body: { name: 'Plank', primaryMuscle: 'upper chest', equipment: 'barbell' },
      },
      'rejected invalid-body',
    ],
    [
      {
        ...customExerciseChange(uuidv7()),
        body: { name: 'Plank', primaryMuscle: 'chest', equipment: 'Body Only' },
      },
      'rejected invalid-body',
    ],
  ] as const;

  const outcomes = outcomesOf(
    await upload(
      identity,
      person.headers,
      sent.map(([change]) => change),
    ),
  );

  assert.deepEqual(
    sent.map(([change]) => outcomes.get(change.key)),
    sent.map(([, expected]) => expected),
  );
  assert.deepEqual(
    (await stored(identity, person.userId)).map(({ name }) => name),
    ['a'.repeat(60)],
  );
});

test('a name with either half of an emoji on its own is refused, because Postgres would store a different character', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);

  const changes = ['Squat \ud83d', 'Squat \udcaa'].map((half) =>
    customExerciseChange(uuidv7(), { name: half }),
  );

  const outcomes = outcomesOf(await upload(identity, person.headers, changes));

  assert.deepEqual(
    changes.map(({ key }) => outcomes.get(key)),
    ['rejected invalid-body', 'rejected invalid-body'],
  );
  assert.deepEqual(await stored(identity, person.userId), []);
});

async function tableAccepts(
  identity: Identity,
  userId: UserId,
  exercise: { name: string; muscle?: string; equipment?: string },
) {
  try {
    await withUser(identity.connections.apiPool, userId, (query) =>
      query(
        'insert into custom_exercises (user_id, id, name, primary_muscle, equipment) values ($1, $2, $3, $4, $5)',
        [
          userId,
          uuidv7(),
          exercise.name,
          exercise.muscle ?? 'chest',
          exercise.equipment ?? 'cable',
        ],
      ),
    );

    return true;
  } catch (error) {
    // 23514: a check constraint. 22021: a NUL byte, which Postgres can't store at all.
    assert.ok(error instanceof Error && 'code' in error);
    assert.ok(error.code === '23514' || error.code === '22021', String(error));

    return false;
  }
}

/** Everything JavaScript's trim removes. */
const SPACES = Array.from(
  '\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff',
);

const name = fc
  .tuple(
    fc.constantFrom('', '', ...SPACES),
    fc.string({
      unit: fc.constantFrom(
        'a',
        'é',
        '体',
        '💪',
        ' ',
        '\u0000',
        '\u0007',
        '\u0085',
        '\n',
        '\u2028',
      ),
      maxLength: 4,
    }),
    fc.constantFrom('', '', 'x'.repeat(58), '💪'.repeat(58)),
    fc.constantFrom('', '', ...SPACES),
  )
  .map((parts) => parts.join(''));

test('property: the table accepts a name exactly when the upload would store it unchanged', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);

  await fc.assert(
    fc.asyncProperty(name, async (candidate) => {
      const parsed = CustomExerciseBody.shape.name.safeParse(candidate);

      assert.equal(
        await tableAccepts(identity, person.userId, { name: candidate }),
        parsed.success && parsed.data === candidate,
      );
    }),
    { numRuns: 300, examples: SPACES.flatMap((space) => [[`${space}a`], [`a${space}`]]) },
  );
});

test('the table accepts every muscle and piece of equipment the form offers, and nothing else', async (t) => {
  const identity = await startIdentity(t);
  const person = await signedInPerson(identity);
  const { primaryMuscle, equipment } = CustomExerciseBody.shape;

  for (const muscle of primaryMuscle.options) {
    assert.ok(await tableAccepts(identity, person.userId, { name: 'Plank', muscle }), muscle);
  }

  for (const item of equipment.options) {
    assert.ok(
      await tableAccepts(identity, person.userId, { name: 'Plank', equipment: item }),
      item,
    );
  }

  assert.equal(await tableAccepts(identity, person.userId, { name: 'Plank', muscle: '' }), false);
  assert.equal(
    await tableAccepts(identity, person.userId, { name: 'Plank', equipment: 'Body Only' }),
    false,
  );
});
