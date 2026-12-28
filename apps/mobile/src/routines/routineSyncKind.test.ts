import { SyncKey, UserId } from '@compound/contracts';

import { migrateLocalDatabase, migrations } from '../localDatabase/migrations.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { Routine } from './routine.ts';
import { createRoutineStore } from './routineStore.ts';
import { onRoutineReceived, routineSyncKind } from './routineSyncKind.ts';

const person = UserId.parse('00000000-0000-4000-8000-000000000001');
const other = UserId.parse('00000000-0000-4000-8000-000000000002');
const always = { sql: '1', params: [] };
const never = { sql: '0', params: [] };

const pushPull = Routine.parse({
  id: '01930000-0000-7000-8000-000000000001',
  name: 'Push pull',
  currentSince: 1_798_000_000_000,
  days: [
    {
      id: '01930000-0000-7000-8000-000000000002',
      name: 'Push',
      exercises: [
        { id: '01930000-0000-7000-8000-000000000003', exerciseId: 'Pushups', sets: 3, reps: 12 },
      ],
    },
    { id: '01930000-0000-7000-8000-000000000004', name: 'Pull', exercises: [] },
  ],
});

const wireBody = {
  name: 'Push pull',
  currentSince: 1_798_000_000_000,
  days: [
    {
      id: '01930000-0000-7000-8000-000000000002',
      name: 'Push',
      exercises: [
        { id: '01930000-0000-7000-8000-000000000003', exerciseId: 'Pushups', sets: 3, reps: 12 },
      ],
    },
    { id: '01930000-0000-7000-8000-000000000004', name: 'Pull', exercises: [] },
  ],
};

async function migrated() {
  const opened = openTestDatabase();

  await migrateLocalDatabase(opened.db);

  return opened;
}

const queued = (native: ReturnType<typeof openTestDatabase>['native']) =>
  native.prepare("SELECT kind, item_id FROM sync_outbox WHERE kind = 'routine'").all();

it('saving a routine queues it to upload in the same write, and it uploads as its name, when it was made current and its days, without the local id', async () => {
  const { db, native } = await migrated();

  try {
    await createRoutineStore(db, person).save(pushPull);

    expect(queued(native)).toEqual([{ kind: 'routine', item_id: pushPull.id }]);
    expect(await routineSyncKind.load(db, { userId: person, itemId: pushPull.id })).toEqual({
      status: 'ready',
      body: wireBody,
    });
  } finally {
    native.close();
  }
});

it('keeps a stored routine the server would refuse queued but unsent, with the reason', async () => {
  const { db, native } = await migrated();

  try {
    await createRoutineStore(db, person).save({ ...pushPull, days: [] });

    expect(await routineSyncKind.load(db, { userId: person, itemId: pushPull.id })).toEqual({
      status: 'invalid',
      reason: 'invalid-body',
    });
  } finally {
    native.close();
  }
});

it('stores a downloaded routine without queuing it back, lists it, and a later edit here queues like any other', async () => {
  const { db, native } = await migrated();
  const store = createRoutineStore(db, person);
  const key = SyncKey.parse('01930000-0000-7000-8000-0000000000ff');

  try {
    const result = await routineSyncKind.receive(
      db,
      { userId: person, itemId: pushPull.id, changedAt: 1000, key, body: wireBody },
      always,
    );

    expect(result).toBe('stored');
    expect(queued(native)).toEqual([]);
    expect(await store.list()).toEqual([pushPull]);

    await store.save({ ...pushPull, name: 'Push pull, block 2' });

    expect(queued(native)).toEqual([{ kind: 'routine', item_id: pushPull.id }]);
  } finally {
    native.close();
  }
});

it("doesn't replace a routine with a newer change here, and calls a body it can't read unreadable", async () => {
  const { db, native } = await migrated();
  const store = createRoutineStore(db, person);
  const key = SyncKey.parse('01930000-0000-7000-8000-0000000000ff');

  try {
    await store.save(pushPull);

    expect(
      await routineSyncKind.receive(
        db,
        {
          userId: person,
          itemId: pushPull.id,
          changedAt: 1000,
          key,
          body: { ...wireBody, name: 'Older' },
        },
        never,
      ),
    ).toBe('skipped');
    expect(
      await routineSyncKind.receive(
        db,
        {
          userId: person,
          itemId: pushPull.id,
          changedAt: 1000,
          key,
          body: { ...wireBody, days: 'many' },
        },
        always,
      ),
    ).toBe('unreadable');
    expect((await store.list()).map((routine) => routine.name)).toEqual(['Push pull']);
  } finally {
    native.close();
  }
});

it('queues once, when it updates, each routine saved before routines synced', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(
      db,
      migrations.filter((migration) => migration.name !== '0010-routine-sync'),
    );
    await db.runAsync(
      'INSERT INTO routines (id, user_id, body) VALUES (?, ?, ?)',
      pushPull.id,
      person,
      JSON.stringify(pushPull),
    );
    await migrateLocalDatabase(db);

    expect(queued(native)).toEqual([{ kind: 'routine', item_id: pushPull.id }]);
  } finally {
    native.close();
  }
});

it('updates an existing locally-saved routine from the server without re-queuing it, and notifies listeners', async () => {
  const { db, native } = await migrated();
  const store = createRoutineStore(db, person);
  const key = SyncKey.parse('01930000-0000-7000-8000-0000000000fe');
  const notified: UserId[] = [];
  const unsubscribe = onRoutineReceived((userId) => notified.push(userId));

  try {
    await store.save(pushPull);
    await db.runAsync('DELETE FROM sync_outbox');

    const updated = { ...wireBody, name: 'Push pull from tablet' };

    const result = await routineSyncKind.receive(
      db,
      { userId: person, itemId: pushPull.id, changedAt: 2000, key, body: updated },
      always,
    );

    expect(result).toBe('stored');
    expect(queued(native)).toEqual([]);
    expect((await store.list()).map((routine) => routine.name)).toEqual(['Push pull from tablet']);
    expect(notified).toEqual([person]);
  } finally {
    unsubscribe();
    native.close();
  }
});

it("refuses to overwrite another account's routine sharing the same id, without notifying listeners", async () => {
  const { db, native } = await migrated();
  const adaStore = createRoutineStore(db, person);
  const graceStore = createRoutineStore(db, other);
  const key = SyncKey.parse('01930000-0000-7000-8000-0000000000fd');
  const notified: UserId[] = [];
  const unsubscribe = onRoutineReceived((userId) => notified.push(userId));

  try {
    await adaStore.save(pushPull);

    const result = await routineSyncKind.receive(
      db,
      {
        userId: other,
        itemId: pushPull.id,
        changedAt: 2000,
        key,
        body: { ...wireBody, name: 'Taken' },
      },
      always,
    );

    expect(result).toBe('skipped');
    expect(await adaStore.list()).toEqual([pushPull]);
    expect(await graceStore.list()).toEqual([]);
    expect(notified).toEqual([]);
  } finally {
    unsubscribe();
    native.close();
  }
});

it('load returns gone for a missing row or another account, and invalid-body without throwing for corrupt JSON', async () => {
  const { db, native } = await migrated();

  try {
    await createRoutineStore(db, person).save(pushPull);

    expect(
      await routineSyncKind.load(db, {
        userId: person,
        itemId: '01930000-0000-7000-8000-000000000999',
      }),
    ).toEqual({ status: 'gone' });
    expect(await routineSyncKind.load(db, { userId: other, itemId: pushPull.id })).toEqual({
      status: 'gone',
    });

    await db.runAsync('UPDATE routines SET body = ? WHERE id = ?', '{corrupt', pushPull.id);
    expect(await routineSyncKind.load(db, { userId: person, itemId: pushPull.id })).toEqual({
      status: 'invalid',
      reason: 'invalid-body',
    });
  } finally {
    native.close();
  }
});
