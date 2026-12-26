import { SyncKey, UserId } from '@compound/contracts';

import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { CustomExercise } from './customExercise.ts';
import { createCustomExerciseStore } from './customExerciseStore.ts';
import { customExerciseSyncKind } from './customExerciseSyncKind.ts';

const ada = UserId.parse('00000000-0000-4000-8000-000000000001');
const grace = UserId.parse('00000000-0000-4000-8000-000000000002');
const key = SyncKey.parse('01930000-0000-7000-8000-0000000000ff');
const always = { sql: '1', params: [] };
const never = { sql: '0', params: [] };

const wireBody = { name: 'Landmine twist', primaryMuscle: 'abdominals', equipment: 'barbell' };

const landmine = CustomExercise.parse({ id: '01930000-0000-7000-8000-000000000011', ...wireBody });

const received = (userId: UserId, body: typeof wireBody) => ({
  userId,
  itemId: landmine.id,
  changedAt: 1000,
  key,
  body,
});

async function migrated() {
  const { db, native } = openTestDatabase();

  await migrateLocalDatabase(db);

  return {
    db,
    adas: createCustomExerciseStore(db, ada),
    graces: createCustomExerciseStore(db, grace),
    queued: () => native.prepare('SELECT user_id, kind, item_id FROM sync_outbox').all(),
    close: () => native.close(),
  };
}

const adasUpload = { user_id: ada, kind: 'custom-exercise', item_id: landmine.id };

it('saving a custom exercise queues it to upload in the same write, without its local id', async () => {
  const { db, adas, queued, close } = await migrated();

  try {
    await adas.save(landmine);

    expect(queued()).toEqual([adasUpload]);
    expect(await customExerciseSyncKind.load(db, { userId: ada, itemId: landmine.id })).toEqual({
      status: 'ready',
      body: wireBody,
    });
    expect(await customExerciseSyncKind.load(db, { userId: grace, itemId: landmine.id })).toEqual({
      status: 'gone',
    });
  } finally {
    close();
  }
});

it('stores a downloaded custom exercise without queuing it back, and a later save here queues it', async () => {
  const { db, adas, queued, close } = await migrated();

  try {
    expect(await customExerciseSyncKind.receive(db, received(ada, wireBody), always)).toBe(
      'stored',
    );
    expect(await adas.list()).toEqual([landmine]);
    expect(queued()).toEqual([]);

    await adas.save(landmine);
    expect(queued()).toEqual([adasUpload]);
  } finally {
    close();
  }
});

it('replaces every field of an exercise saved here with a newer edit from another phone, without queuing it back', async () => {
  const { db, adas, queued, close } = await migrated();

  const edited = {
    name: 'Landmine press',
    primaryMuscle: 'shoulders',
    equipment: 'dumbbell',
  };

  try {
    await adas.save(landmine);
    await db.runAsync('DELETE FROM sync_outbox');

    expect(await customExerciseSyncKind.receive(db, received(ada, edited), always)).toBe('stored');
    expect(await adas.list()).toEqual([{ id: landmine.id, ...edited }]);
    expect(queued()).toEqual([]);
  } finally {
    close();
  }
});

it("doesn't replace a custom exercise with a newer change here, and calls a body it can't read unreadable", async () => {
  const { db, adas, close } = await migrated();

  try {
    await adas.save(landmine);

    expect(
      await customExerciseSyncKind.receive(
        db,
        received(ada, { ...wireBody, name: 'Older' }),
        never,
      ),
    ).toBe('skipped');
    expect(
      await customExerciseSyncKind.receive(
        db,
        received(ada, { ...wireBody, equipment: 'jet pack' }),
        always,
      ),
    ).toBe('unreadable');
    expect(await adas.list()).toEqual([landmine]);
  } finally {
    close();
  }
});

it('downloads an exercise for one person on a phone where someone else has the same id', async () => {
  const { db, adas, graces, close } = await migrated();

  try {
    await adas.save(landmine);

    expect(
      await customExerciseSyncKind.receive(
        db,
        received(grace, { ...wireBody, name: "Grace's twist" }),
        always,
      ),
    ).toBe('stored');
    expect(await graces.list()).toEqual([{ ...landmine, name: "Grace's twist" }]);
    expect(await adas.list()).toEqual([landmine]);
  } finally {
    close();
  }
});

it('keeps a stored exercise the server would refuse unsent, with the reason', async () => {
  const { db, adas, close } = await migrated();

  try {
    await adas.save(landmine);
    await db.runAsync("UPDATE custom_exercises SET equipment = 'jet pack'");

    expect(await customExerciseSyncKind.load(db, { userId: ada, itemId: landmine.id })).toEqual({
      status: 'invalid',
      reason: 'invalid-body',
    });
  } finally {
    close();
  }
});
