import { UserId } from '@compound/contracts';
import fc from 'fast-check';

import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { Workout, WorkoutId } from '../workout/workout.ts';
import { createWorkoutStore } from '../workout/workoutStore.ts';
import { workoutSyncKind } from '../workout/workoutSyncKind.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { createSyncRunner, type Pull, type Upload } from './syncRunner.ts';
import { lastWriteWinsServer } from './testServer.ts';

const person = UserId.parse('01930000-0000-7000-8000-00000000000a');
const workoutIds = [1, 2].map((n) => WorkoutId.parse(`01930000-000${n}-7000-8000-000000000001`));

function finished(id: WorkoutId, reps: string) {
  const setId = id.replace(/1$/, '3');

  return Workout.parse({
    id,
    startedAt: 1_000_000,
    finishedAt: 4_600_000,
    exercises: [
      {
        id: id.replace(/1$/, '2'),
        exerciseId: 'Barbell_Squat',
        sets: [{ id: setId, reps, weight: '100', unit: 'kg', done: true }],
      },
    ],
  });
}

type Server = ReturnType<typeof lastWriteWinsServer>;

/** A phone with its own database, whose clock runs `skewMs` off. */
async function phone(server: Server, skewMs = 0) {
  const { native, db } = openTestDatabase();

  await migrateLocalDatabase(db);

  const store = createWorkoutStore(db, person);
  let reloads = 0;
  let loseAnswer = false;
  let beforePageLands: (() => Promise<void>) | null = null;

  const upload: Upload = async (changes, signal) => {
    const result = await server.upload(changes, signal);

    if (loseAnswer) {
      loseAnswer = false;
      throw new Error('The answer was lost');
    }

    return result;
  };

  const pull: Pull = async (request, signal) => {
    const page = await server.pull(request, signal);

    await beforePageLands?.();
    beforePageLands = null;

    return page;
  };

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [{ ...workoutSyncKind, onDownloaded: () => (reloads += 1) }],
    upload,
    pull,
    appVersion: '1.0.0',
    wakeUps: [],
    retryDelaysMs: [2 ** 30],
  });

  /** Runs a change and stamps what it queued with this phone's clock. */
  async function change<T>(make: () => Promise<T>) {
    const before = native.prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM sync_outbox').all();

    await make();
    native
      .prepare(
        "UPDATE sync_outbox SET changed_at = changed_at + ? WHERE rowid > json_extract(?, '$[0].n')",
      )
      .run(skewMs, JSON.stringify(before));
  }

  return {
    store,
    save: (workout: Workout) => change(() => store.save(workout)),
    edit: (workout: Workout) =>
      change(() => store.replaceFinished({ ...workout, finishedAt: 4_600_000 })),
    remove: (id: WorkoutId) => change(() => store.removeFinished(id)),
    sync: async (options: { loseAnswer?: boolean; beforePageLands?: () => Promise<void> } = {}) => {
      loseAnswer = options.loseAnswer ?? false;
      beforePageLands = options.beforePageLands ?? null;
      runner.kick();
      await runner.settled();
      loseAnswer = false;
    },
    /** How many times a download asked for what's on screen to be read again. */
    reloads: () => reloads,
    queued: () => native.prepare('SELECT item_id FROM sync_outbox').all(),
    close: () => {
      runner.stop();
      native.close();
    },
  };
}

const [squats = WorkoutId.parse('')] = workoutIds;

it('a workout deleted on one phone leaves another phone the next time it syncs, and nothing queues there', async () => {
  const server = lastWriteWinsServer();
  const mine = await phone(server);
  const tablet = await phone(server);

  try {
    await mine.save(finished(squats, '5'));
    await mine.sync();
    await tablet.sync();
    expect(await tablet.store.byId(squats)).not.toBeNull();

    await mine.remove(squats);
    await mine.sync();
    expect(server.stored.get(squats)?.body).toBeNull();
    expect(mine.queued()).toEqual([]);

    await tablet.sync();
    expect(await tablet.store.byId(squats)).toBeNull();
    expect(tablet.queued()).toEqual([]);
  } finally {
    mine.close();
    tablet.close();
  }
});

it("a delete made here doesn't have the screen read everything again when it comes back down, and another phone's does", async () => {
  const server = lastWriteWinsServer();
  const mine = await phone(server);
  const tablet = await phone(server);

  try {
    await mine.save(finished(squats, '5'));
    await mine.sync();
    await tablet.sync();

    const before = { mine: mine.reloads(), tablet: tablet.reloads() };

    await mine.remove(squats);
    await mine.sync();
    await tablet.sync();

    expect(mine.reloads() - before.mine).toBe(0);
    expect(tablet.reloads() - before.tablet).toBe(1);
  } finally {
    mine.close();
    tablet.close();
  }
});

it('a workout deleted while a download holding a later edit of it is on its way does not come back with that page', async () => {
  const server = lastWriteWinsServer();
  const mine = await phone(server);
  const tablet = await phone(server, 60_000);

  try {
    await mine.save(finished(squats, '5'));
    await mine.sync();
    await tablet.sync();
    await tablet.edit(finished(squats, '9'));
    await tablet.sync();

    await mine.sync({ beforePageLands: () => mine.remove(squats) });

    expect(await mine.store.byId(squats)).toBeNull();
  } finally {
    mine.close();
    tablet.close();
  }
});

it('property: across two phones with clocks apart, lost answers and any order of syncs, a deleted workout never comes back and the rest end the same everywhere', async () => {
  const action = fc.record({
    type: fc.constantFrom('save', 'edit', 'delete', 'sync', 'sync', 'lose-answer'),
    phone: fc.integer({ min: 0, max: 1 }),
    workout: fc.integer({ min: 0, max: 1 }),
    reps: fc.integer({ min: 1, max: 999 }).map(String),
  });

  await fc.assert(
    fc.asyncProperty(
      fc.array(action, { maxLength: 16 }),
      fc.integer({ min: -120_000, max: 120_000 }),
      async (planned, skewMs) => {
        const server = lastWriteWinsServer();
        const phones = [await phone(server), await phone(server, skewMs)];
        const everSaved = new Set<WorkoutId>();
        const deleted = new Set<WorkoutId>();
        const goneFrom = phones.map(() => new Set<WorkoutId>());

        try {
          for (const step of planned) {
            const on = phones[step.phone];
            const id = workoutIds[step.workout];

            if (on === undefined || id === undefined) {
              continue;
            }

            switch (step.type) {
              case 'save':
                // An id is made on one phone, once.
                if (!everSaved.has(id)) {
                  everSaved.add(id);
                  await on.save(finished(id, step.reps));
                }

                break;
              case 'edit':
                await on.edit(finished(id, step.reps));
                break;
              case 'delete':
                if ((await on.store.byId(id)) !== null) {
                  await on.remove(id);
                  deleted.add(id);
                  goneFrom[step.phone]?.add(id);
                }

                break;
              case 'sync':
              case 'lose-answer':
                await on.sync({ loseAnswer: step.type === 'lose-answer' });
                break;
            }

            for (const [index, gone] of goneFrom.entries()) {
              for (const goneId of gone) {
                expect(await phones[index]?.store.byId(goneId)).toBeNull();
              }
            }
          }

          for (let round = 0; round < 3; round += 1) {
            for (const each of phones) {
              await each.sync();
            }
          }

          for (const id of everSaved) {
            const [first, second] = await Promise.all(phones.map((each) => each.store.byId(id)));

            expect(first === null).toBe(deleted.has(id));
            expect(second).toEqual(first);
            expect(server.stored.get(id)?.body === null).toBe(deleted.has(id));
          }

          expect(phones.map((each) => each.queued())).toEqual([[], []]);
        } finally {
          for (const each of phones) {
            each.close();
          }
        }
      },
    ),
    { numRuns: 60 },
  );
}, 30_000);
