import {
  Exercise,
  SyncCursor,
  SyncKey,
  UserId,
  WorkoutBody,
  type SyncPulledItem,
} from '@compound/contracts';
import fc from 'fast-check';
import { z } from 'zod';

import { migrateLocalDatabase, type LocalDatabase } from '../localDatabase/migrations.ts';
import { uuidv7 } from '../localDatabase/uuidv7.ts';
import { Workout, WorkoutId } from '../workout/workout.ts';
import { createWorkoutStore } from '../workout/workoutStore.ts';
import { workoutSyncKind } from '../workout/workoutSyncKind.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import type { SyncKind } from './kinds.ts';
import { createSyncRunner, type Pull, type Upload } from './syncRunner.ts';

const person = UserId.parse('01930000-0000-7000-8000-00000000000a');

const nothingToUpload: Upload = async () => ({ status: 'uploaded', outcomes: [] });

function serverWorkout(
  n: number,
  sets: WorkoutBody['exercises'][number]['sets'],
): SyncPulledItem & { body: WorkoutBody } {
  const hex = n.toString(16).padStart(4, '0');

  return {
    itemId: `01930000-${hex}-7000-8000-000000000001`,
    changedAt: 5_000_000 + n,
    key: SyncKey.parse(`01930000-${hex}-7000-8000-0000000000ff`),
    body: {
      startedAt: 1_000_000,
      finishedAt: 4_600_000,
      routineDay: null,
      exercises: [
        {
          id: `01930000-${hex}-7000-8000-000000000002`,
          exerciseId: Exercise.shape.id.parse('Barbell_Squat'),
          sets,
        },
      ],
    },
  };
}

/** Serves `items` one per page, the way the server pages a longer history, and records each request's cursor. */
function servingHistory(items: readonly SyncPulledItem[]) {
  const asked: (string | null)[] = [];

  const pull: Pull = async ({ after }) => {
    asked.push(after);

    const from = after === null ? 0 : Number(after.split('.')[0]);
    const item = items[from];

    return {
      status: 'pulled',
      page: {
        items: item === undefined ? [] : [item],
        cursor: item === undefined ? after : SyncCursor.parse(`${from + 1}.${item.itemId}`),
        more: from + 1 < items.length,
      },
    };
  };

  return { pull, asked };
}

/**
 * Keeps each item's newest change by (changedAt, key), as the server's claim does, numbers each win, and sends down
 * what won after the cursor. `edit` is another device's upload.
 */
function lastWriteWinsServer() {
  const stored = new Map<string, SyncPulledItem & { seq: number }>();
  let seq = 0;

  function claim(item: SyncPulledItem) {
    const current = stored.get(item.itemId);

    const newer =
      current === undefined ||
      item.changedAt > current.changedAt ||
      (item.changedAt === current.changedAt && item.key > current.key);

    if (newer) {
      seq += 1;
      stored.set(item.itemId, { ...item, seq });
    }

    return newer;
  }

  const upload: Upload = async (changes) => ({
    status: 'uploaded',
    outcomes: changes.map(({ key, itemId, changedAt, body }) => ({
      key,
      outcome: claim({ key, itemId, changedAt, body }) ? ('applied' as const) : ('stale' as const),
    })),
  });

  const pull: Pull = async ({ after }) => {
    const from = after === null ? 0 : Number(after.split('.')[0]);

    const items = [...stored.values()]
      .filter((item) => item.seq > from)
      .toSorted((a, b) => a.seq - b.seq);

    const last = items.at(-1);

    return {
      status: 'pulled',
      page: {
        items: items.map(({ seq: _seq, ...item }) => item),
        cursor: last === undefined ? after : SyncCursor.parse(`${last.seq}.${last.itemId}`),
        more: false,
      },
    };
  };

  return { upload, pull, edit: claim, stored };
}

function setsOf(workout: Workout | null) {
  return workout?.exercises.flatMap((exercise) =>
    exercise.sets.map(({ reps, weight }) => ({ reps, weight })),
  );
}

async function migratedDatabase() {
  const opened = openTestDatabase();

  await migrateLocalDatabase(opened.db);

  return opened;
}

it('a fresh install downloads every page of past workouts into the local database, as the logger stores them', async () => {
  const { native, db } = await migratedDatabase();

  const bodyweight = serverWorkout(1, [
    { id: '01930000-0001-7000-8000-000000000003', reps: 12, weight: null, unit: 'kg' },
  ]);

  const loaded = serverWorkout(2, [
    { id: '01930000-0002-7000-8000-000000000003', reps: 5, weight: 102.5, unit: 'lb' },
  ]);

  const routineDay = {
    routineId: '01930000-0000-7000-8000-000000000021',
    dayId: '01930000-0000-7000-8000-000000000022',
    routineName: 'Upper/lower',
    dayName: 'Lower',
  };

  const fromRoutine = { ...bodyweight, body: { ...bodyweight.body, routineDay } };
  const server = servingHistory([fromRoutine, loaded]);

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: nothingToUpload,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  const store = createWorkoutStore(db, person);

  try {
    runner.kick();
    await runner.settled();

    expect(await store.byId(WorkoutId.parse(bodyweight.itemId))).toEqual({
      id: bodyweight.itemId,
      startedAt: 1_000_000,
      finishedAt: 4_600_000,
      routineDay,
      exercises: [
        {
          id: '01930000-0001-7000-8000-000000000002',
          exerciseId: 'Barbell_Squat',
          sets: [
            {
              id: '01930000-0001-7000-8000-000000000003',
              reps: '12',
              weight: '',
              unit: 'kg',
              done: true,
            },
          ],
        },
      ],
    });
    expect(await store.byId(WorkoutId.parse(loaded.itemId))).toEqual({
      id: loaded.itemId,
      startedAt: 1_000_000,
      finishedAt: 4_600_000,
      routineDay: null,
      exercises: [
        {
          id: '01930000-0002-7000-8000-000000000002',
          exerciseId: 'Barbell_Squat',
          sets: [
            {
              id: '01930000-0002-7000-8000-000000000003',
              reps: '5',
              weight: '102.5',
              unit: 'lb',
              done: true,
            },
          ],
        },
      ],
    });
    expect(server.asked).toEqual([null, `1.${bodyweight.itemId}`]);
    expect(await store.active()).toBeNull();
  } finally {
    runner.stop();
    native.close();
  }
});

it('however downloads repeat pages (a crash before the cursor saved, or a page asked for twice), each workout is stored once as its newest version and nothing queues to upload', async () => {
  const actions = fc.array(
    fc.oneof(
      fc.record({
        type: fc.constant('edit' as const),
        workout: fc.integer({ min: 1, max: 3 }),
        reps: fc.array(fc.integer({ min: 1, max: 999 }), { minLength: 1, maxLength: 3 }),
      }),
      fc.record({ type: fc.constant('sync' as const), rewind: fc.nat() }),
    ),
    { maxLength: 12 },
  );

  await fc.assert(
    fc.asyncProperty(actions, async (planned) => {
      const { native, db } = await migratedDatabase();
      const server = lastWriteWinsServer();
      const seen: (SyncCursor | null)[] = [null];
      let rewind: number | null = null;

      // Asks once from a cursor already used, as a phone that crashed before saving its cursor would.
      const pull: Pull = async ({ kind, after }, signal) => {
        const from = rewind === null ? after : (seen[rewind % seen.length] ?? null);

        rewind = null;

        const result = await server.pull({ kind, after: from }, signal);

        if (result.status === 'pulled') {
          seen.push(result.page.cursor);
        }

        return result;
      };

      const runner = createSyncRunner({
        db,
        userId: person,
        kinds: [workoutSyncKind],
        upload: server.upload,
        pull,
        appVersion: '1.0.0',
        wakeUps: [],
      });

      const store = createWorkoutStore(db, person);
      let clock = 5_000_000;

      try {
        for (const action of planned) {
          if (action.type === 'edit') {
            clock += 1;
            server.edit({
              ...serverWorkout(
                action.workout,
                action.reps.map((reps, index) => ({
                  id: `01930000-000${action.workout}-7000-8000-00000000010${index}`,
                  reps,
                  weight: null,
                  unit: 'kg',
                })),
              ),
              changedAt: clock,
            });
          } else {
            rewind = action.rewind;
            runner.kick();
            await runner.settled();
          }
        }

        rewind = null;
        runner.kick();
        await runner.settled();

        for (const [itemId, item] of server.stored) {
          const sets = WorkoutBody.parse(item.body).exercises.flatMap((exercise) =>
            exercise.sets.map(({ reps }) => ({ reps: String(reps), weight: '' })),
          );

          expect(setsOf(await store.byId(WorkoutId.parse(itemId)))).toEqual(sets);
        }

        expect(native.prepare('SELECT COUNT(*) AS n FROM workouts').all()).toEqual([
          { n: server.stored.size },
        ]);
        expect(native.prepare('SELECT key FROM sync_outbox').all()).toEqual([]);
      } finally {
        runner.stop();
        native.close();
      }
    }),
    { numRuns: 40 },
  );
});

it('an edit made on this phone while a download runs is kept unless the other device edited later', async () => {
  const { native, db } = await migratedDatabase();
  const server = lastWriteWinsServer();
  const store = createWorkoutStore(db, person);

  const kept = serverWorkout(1, [
    { id: '01930000-0001-7000-8000-000000000003', reps: 5, weight: 100, unit: 'kg' },
  ]);

  const replaced = serverWorkout(2, [
    { id: '01930000-0002-7000-8000-000000000003', reps: 5, weight: 100, unit: 'kg' },
  ]);

  let editDuringDownload = false;

  const pull: Pull = async (request, signal) => {
    if (editDuringDownload) {
      editDuringDownload = false;

      for (const id of [kept.itemId, replaced.itemId]) {
        const workout = await store.byId(WorkoutId.parse(id));

        if (workout !== null) {
          await store.save({
            ...workout,
            exercises: workout.exercises.map((exercise) => ({
              ...exercise,
              sets: exercise.sets.map((set) => ({ ...set, reps: '7' })),
            })),
          });
        }
      }
    }

    return server.pull(request, signal);
  };

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: server.upload,
    pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  try {
    server.edit(kept);
    server.edit(replaced);
    runner.kick();
    await runner.settled();

    const now = Date.now();

    server.edit({
      ...serverWorkout(1, [
        { id: '01930000-0001-7000-8000-000000000003', reps: 1, weight: 1, unit: 'kg' },
      ]),
      changedAt: now - 60_000,
    });
    server.edit({
      ...serverWorkout(2, [
        { id: '01930000-0002-7000-8000-000000000003', reps: 9, weight: 90, unit: 'kg' },
      ]),
      changedAt: now + 60_000,
    });
    editDuringDownload = true;
    runner.kick();
    await runner.settled();

    expect(setsOf(await store.byId(WorkoutId.parse(kept.itemId)))).toEqual([
      { reps: '7', weight: '100' },
    ]);
    expect(setsOf(await store.byId(WorkoutId.parse(replaced.itemId)))).toEqual([
      { reps: '9', weight: '90' },
    ]);
    expect(native.prepare('SELECT item_id FROM sync_outbox ORDER BY item_id').all()).toEqual([
      { item_id: kept.itemId },
      { item_id: replaced.itemId },
    ]);
  } finally {
    runner.stop();
    native.close();
  }
});

it('a workout in progress on this phone is never replaced by one sent down under the same id', async () => {
  const { native, db } = await migratedDatabase();

  const sent = serverWorkout(1, [
    { id: '01930000-0001-7000-8000-000000000003', reps: 5, weight: 100, unit: 'kg' },
  ]);

  const server = servingHistory([sent]);

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: nothingToUpload,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  const store = createWorkoutStore(db, person);

  const inProgress = Workout.parse({
    id: sent.itemId,
    startedAt: 1_000_000,
    finishedAt: null,
    exercises: [],
  });

  try {
    await store.save(inProgress);
    runner.kick();
    await runner.settled();

    expect(await store.active()).toEqual(inProgress);
  } finally {
    runner.stop();
    native.close();
  }
});

it('an upload the server keeps failing does not stop downloads, and stays queued for the next try', async () => {
  const { native, db } = await migratedDatabase();

  const sent = serverWorkout(1, [
    { id: '01930000-0001-7000-8000-000000000003', reps: 5, weight: 100, unit: 'kg' },
  ]);

  const server = servingHistory([sent]);

  const failing: Upload = async () => {
    throw new Error('The server answered 500');
  };

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: failing,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
    retryDelaysMs: [60_000],
  });

  const store = createWorkoutStore(db, person);

  try {
    await store.save(
      Workout.parse({
        id: '01930000-0009-7000-8000-000000000001',
        startedAt: 0,
        finishedAt: 60_000,
        exercises: [],
      }),
    );
    runner.kick();
    await runner.settled();

    expect(await store.byId(WorkoutId.parse(sent.itemId))).not.toBeNull();
    expect(native.prepare('SELECT item_id FROM sync_outbox').all()).toEqual([
      { item_id: '01930000-0009-7000-8000-000000000001' },
    ]);
  } finally {
    runner.stop();
    native.close();
  }
});

const DraftNoteBody = z.object({ text: z.string() });
const DraftNoteRow = z.object({ text: z.string(), draft: z.string() });

/**
 * A kind with a local-only `draft` field and no body-equality shortcut in `receive`, so only `sync_held` and the
 * outbox guard stop a phone's own upload coming back down from overwriting local data.
 */
async function createDraftNotes(db: LocalDatabase, userId: UserId) {
  await db.execAsync(`
    CREATE TABLE draft_notes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      text TEXT NOT NULL,
      draft TEXT NOT NULL
    );
  `);

  const kind: SyncKind = {
    kind: 'draft_note',
    load: async (localDb, { userId: owner, itemId }) => {
      const rows = await localDb.getAllAsync(
        'SELECT text FROM draft_notes WHERE user_id = ? AND id = ?',
        owner,
        itemId,
      );

      const row = DraftNoteBody.safeParse(rows[0]);

      return row.success ? { status: 'ready', body: row.data } : { status: 'gone' };
    },
    receive: async (localDb, { userId: owner, itemId, body }, unlessNewerHere) => {
      const parsed = DraftNoteBody.safeParse(body);

      if (!parsed.success) {
        return 'unreadable';
      }

      const { changes } = await localDb.runAsync(
        `INSERT INTO draft_notes (id, user_id, text, draft)
          SELECT ?, ?, ?, '' WHERE ${unlessNewerHere.sql}
          ON CONFLICT(id) DO UPDATE SET text = excluded.text, draft = ''
            WHERE draft_notes.user_id = excluded.user_id`,
        itemId,
        owner,
        parsed.data.text,
        ...unlessNewerHere.params,
      );

      return changes > 0 ? 'stored' : 'skipped';
    },
  };

  async function save(note: { id: string; text: string; draft: string; changedAt?: number }) {
    const changedAt = note.changedAt ?? Date.now();
    const key = SyncKey.parse(uuidv7(changedAt));

    await db.runAsync(
      'INSERT INTO draft_notes (id, user_id, text, draft) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET text = excluded.text, draft = excluded.draft',
      note.id,
      userId,
      note.text,
      note.draft,
    );
    await db.runAsync(
      'INSERT INTO sync_outbox (key, user_id, kind, item_id, changed_at) VALUES (?, ?, ?, ?, ?)',
      key,
      userId,
      'draft_note',
      note.id,
      changedAt,
    );

    return { key, changedAt };
  }

  async function read(id: string) {
    const rows = await db.getAllAsync(
      'SELECT text, draft FROM draft_notes WHERE user_id = ? AND id = ?',
      userId,
      id,
    );

    return DraftNoteRow.parse(rows[0]);
  }

  return { kind, save, read };
}

it("this phone's own upload coming back down is recorded as held and leaves its copy as it was", async () => {
  const { native, db } = await migratedDatabase();
  const server = lastWriteWinsServer();
  const notes = await createDraftNotes(db, person);

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [notes.kind],
    upload: server.upload,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  const noteId = '01930000-0009-7000-8000-000000000001';

  try {
    const saved = await notes.save({ id: noteId, text: 'Squat cue', draft: 'knees out' });

    runner.kick();
    await runner.settled();
    runner.kick();
    await runner.settled();

    expect(server.stored.has(noteId)).toBe(true);
    expect(await notes.read(noteId)).toEqual({ text: 'Squat cue', draft: 'knees out' });
    expect(
      native.prepare('SELECT changed_at, key FROM sync_held WHERE item_id = ?').all(noteId),
    ).toEqual([{ changed_at: saved.changedAt, key: saved.key }]);
  } finally {
    runner.stop();
    native.close();
  }
});

it('an edit here that the server answers stale, losing to a later one from another device, gives way to it in the same sync', async () => {
  const { native, db } = await migratedDatabase();
  const server = lastWriteWinsServer();

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: server.upload,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  const store = createWorkoutStore(db, person);

  // Stamped by a tablet whose clock is a minute ahead of this phone's.
  const tablet = {
    ...serverWorkout(1, [
      { id: '01930000-0001-7000-8000-000000000003', reps: 9, weight: 90, unit: 'kg' },
    ]),
    changedAt: Date.now() + 60_000,
  };

  try {
    server.edit(tablet);
    runner.kick();
    await runner.settled();

    const downloaded = await store.byId(WorkoutId.parse(tablet.itemId));

    if (downloaded === null) {
      throw new Error('The workout did not come down');
    }

    await store.save({
      ...downloaded,
      exercises: downloaded.exercises.map((exercise) => ({
        ...exercise,
        sets: exercise.sets.map((set) => ({ ...set, reps: '1' })),
      })),
    });
    runner.kick();
    await runner.settled();

    expect(setsOf(await store.byId(WorkoutId.parse(tablet.itemId)))).toEqual([
      { reps: '9', weight: '90' },
    ]);
  } finally {
    runner.stop();
    native.close();
  }
});

const fullerCopy = Workout.parse({
  id: '01930000-0009-7000-8000-000000000001',
  startedAt: 0,
  finishedAt: 60_000,
  exercises: [
    {
      id: '01930000-0009-7000-8000-000000000002',
      exerciseId: 'Barbell_Squat',
      sets: [
        {
          id: '01930000-0009-7000-8000-000000000003',
          reps: '5',
          weight: '60.50',
          unit: 'kg',
          done: true,
        },
        {
          id: '01930000-0009-7000-8000-000000000004',
          reps: '3',
          weight: '70',
          unit: 'kg',
          done: false,
        },
      ],
    },
  ],
});

it("an upload replayed after its answer was lost, so answered stale, still leaves this phone's copy as it was", async () => {
  const { native, db } = await migratedDatabase();
  const server = lastWriteWinsServer();
  const notes = await createDraftNotes(db, person);
  const noteId = '01930000-0009-7000-8000-000000000001';
  let answers = 0;

  // The first upload is stored but its answer never arrives; the retry finds it already there.
  const losingFirstAnswer: Upload = async (changes, signal) => {
    const result = await server.upload(changes, signal);

    answers += 1;

    if (answers === 1) {
      throw new Error('The answer was lost');
    }

    return result;
  };

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [notes.kind],
    upload: losingFirstAnswer,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
    retryDelaysMs: [60_000],
  });

  try {
    const saved = await notes.save({ id: noteId, text: 'Bench cue', draft: 'pause 1s' });

    runner.kick();
    await runner.settled();
    expect(await notes.read(noteId)).toEqual({ text: 'Bench cue', draft: 'pause 1s' });

    runner.kick();
    await runner.settled();

    expect(answers).toBe(2);
    expect(native.prepare('SELECT key FROM sync_outbox').all()).toEqual([]);
    expect(await notes.read(noteId)).toEqual({ text: 'Bench cue', draft: 'pause 1s' });
    expect(
      native.prepare('SELECT changed_at, key FROM sync_held WHERE item_id = ?').all(noteId),
    ).toEqual([{ changed_at: saved.changedAt, key: saved.key }]);
  } finally {
    runner.stop();
    native.close();
  }
});

it('a workout uploaded before this app recorded which change each copy holds keeps its copy when it first comes down', async () => {
  const { native, db } = await migratedDatabase();
  const server = lastWriteWinsServer();

  const nothingToDownload: Pull = async () => ({
    status: 'pulled',
    page: { items: [], cursor: null, more: false },
  });

  const store = createWorkoutStore(db, person);

  const uploading = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: server.upload,
    pull: nothingToDownload,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  try {
    await store.save(fullerCopy);
    uploading.kick();
    await uploading.settled();
    uploading.stop();
    // As on a phone that uploaded it before 0007-sync-download-state existed.
    native.exec('DELETE FROM sync_held');

    const updated = createSyncRunner({
      db,
      userId: person,
      kinds: [workoutSyncKind],
      upload: server.upload,
      pull: server.pull,
      appVersion: '1.1.0',
      wakeUps: [],
    });

    updated.kick();
    await updated.settled();
    updated.stop();

    expect(server.stored.has(fullerCopy.id)).toBe(true);
    expect(await store.byId(fullerCopy.id)).toEqual(fullerCopy);
  } finally {
    native.close();
  }
});

it('an edit the server refused for its clock does not hold back the version another device stored, and gives way to it', async () => {
  const { native, db } = await migratedDatabase();

  const tablet = serverWorkout(1, [
    { id: '01930000-0001-7000-8000-000000000003', reps: 9, weight: 90, unit: 'kg' },
  ]);

  const server = lastWriteWinsServer();

  const refusingClock: Upload = async (changes) => ({
    status: 'uploaded',
    outcomes: changes.map(({ key }) => ({
      key,
      outcome: 'rejected' as const,
      reason: 'clock' as const,
    })),
  });

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: refusingClock,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  const store = createWorkoutStore(db, person);

  try {
    const sent = { ...tablet, changedAt: Date.now() - 60_000 };

    await store.save(
      Workout.parse({
        id: tablet.itemId,
        startedAt: 1_000_000,
        finishedAt: 4_600_000,
        exercises: [],
      }),
    );
    server.edit(sent);
    runner.kick();
    await runner.settled();

    expect(setsOf(await store.byId(WorkoutId.parse(tablet.itemId)))).toEqual([
      { reps: '9', weight: '90' },
    ]);
    expect(native.prepare('SELECT key FROM sync_outbox').all()).toEqual([]);
    expect(
      native.prepare('SELECT changed_at, key FROM sync_held WHERE item_id = ?').all(tablet.itemId),
    ).toEqual([{ changed_at: sent.changedAt, key: sent.key }]);
  } finally {
    runner.stop();
    native.close();
  }
});

it('a workout edited here and rejected for a reason other than the clock is not replaced by an older version from another device', async () => {
  const { native, db } = await migratedDatabase();

  const olderTablet = serverWorkout(1, [
    { id: '01930000-0001-7000-8000-000000000003', reps: 1, weight: 1, unit: 'kg' },
  ]);

  const server = lastWriteWinsServer();

  const refusingTooLarge: Upload = async (changes) => ({
    status: 'uploaded',
    outcomes: changes.map(({ key }) => ({
      key,
      outcome: 'rejected' as const,
      reason: 'too-large' as const,
    })),
  });

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: refusingTooLarge,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  const store = createWorkoutStore(db, person);

  const local = Workout.parse({
    id: olderTablet.itemId,
    startedAt: 1_000_000,
    finishedAt: 4_600_000,
    exercises: [
      {
        id: '01930000-0001-7000-8000-000000000002',
        exerciseId: 'Barbell_Squat',
        sets: [
          {
            id: '01930000-0001-7000-8000-000000000003',
            reps: '7',
            weight: '100',
            unit: 'kg',
            done: true,
          },
        ],
      },
    ],
  });

  try {
    await store.save(local);
    server.edit({ ...olderTablet, changedAt: Date.now() - 60_000 });
    runner.kick();
    await runner.settled();

    expect(setsOf(await store.byId(local.id))).toEqual([{ reps: '7', weight: '100' }]);
    expect(native.prepare('SELECT item_id, rejected_reason FROM sync_outbox').all()).toEqual([
      { item_id: local.id, rejected_reason: 'too-large' },
    ]);
  } finally {
    runner.stop();
    native.close();
  }
});

it('stopping during a download, as signing out or switching account does, writes nothing and saves no cursor, even if the server answers', async () => {
  const { native, db } = await migratedDatabase();

  const sent = serverWorkout(1, [
    { id: '01930000-0001-7000-8000-000000000003', reps: 5, weight: 100, unit: 'kg' },
  ]);

  const store = createWorkoutStore(db, person);
  let resolvePullStarted = () => {};
  let resolveAnswer = () => {};

  const pullStarted = new Promise<void>((resolve) => {
    resolvePullStarted = resolve;
  });

  const answer = new Promise<void>((resolve) => {
    resolveAnswer = resolve;
  });

  let aborted = false;

  const pull: Pull = async (_request, signal) => {
    signal.addEventListener('abort', () => {
      aborted = true;
    });
    resolvePullStarted();
    await answer;

    return {
      status: 'pulled',
      page: { items: [sent], cursor: SyncCursor.parse(`1.${sent.itemId}`), more: false },
    };
  };

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: nothingToUpload,
    pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  try {
    runner.kick();
    await pullStarted;
    runner.stop();
    resolveAnswer();
    await runner.settled();

    expect(aborted).toBe(true);
    expect(await store.byId(WorkoutId.parse(sent.itemId))).toBeNull();
    expect(native.prepare('SELECT item_id FROM sync_held').all()).toEqual([]);
    expect(native.prepare('SELECT kind FROM sync_cursors').all()).toEqual([]);
  } finally {
    native.close();
  }
});

it('a page whose items fail partway through is asked for again from the same cursor, and the item that failed still comes down', async () => {
  const { native, db } = await migratedDatabase();

  const first: SyncPulledItem = {
    itemId: '01930000-0001-7000-8000-000000000001',
    changedAt: 1,
    key: SyncKey.parse('01930000-0001-7000-8000-0000000000aa'),
    body: { text: 'one' },
  };

  const second: SyncPulledItem = {
    itemId: '01930000-0002-7000-8000-000000000001',
    changedAt: 2,
    key: SyncKey.parse('01930000-0002-7000-8000-0000000000aa'),
    body: { text: 'two' },
  };

  const pageCursor = SyncCursor.parse(`2.${second.itemId}`);
  const asked: (string | null)[] = [];
  const stored = new Map<string, unknown>();
  let failedOnce = false;

  const pull: Pull = async ({ after }) => {
    asked.push(after);

    return {
      status: 'pulled',
      page:
        after === null
          ? { items: [first, second], cursor: pageCursor, more: false }
          : { items: [], cursor: after, more: false },
    };
  };

  const flakyKind: SyncKind = {
    kind: 'flaky',
    load: async () => ({ status: 'gone' }),
    receive: async (_db, { itemId, body }) => {
      if (itemId === second.itemId && !failedOnce) {
        failedOnce = true;
        throw new Error('disk write failed');
      }

      stored.set(itemId, body);

      return 'stored';
    },
  };

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [flakyKind],
    upload: nothingToUpload,
    pull,
    appVersion: '1.0.0',
    wakeUps: [],
    retryDelaysMs: [60_000],
  });

  try {
    runner.kick();
    await runner.settled();
    expect(asked).toEqual([null]);
    expect(stored.has(second.itemId)).toBe(false);
    expect(native.prepare('SELECT cursor FROM sync_cursors').all()).toEqual([]);

    runner.kick();
    await runner.settled();
    expect(asked).toEqual([null, null]);
    expect(stored.get(first.itemId)).toEqual({ text: 'one' });
    expect(stored.get(second.itemId)).toEqual({ text: 'two' });
    expect(native.prepare('SELECT cursor FROM sync_cursors').all()).toEqual([
      { cursor: pageCursor },
    ]);
  } finally {
    runner.stop();
    native.close();
  }
});

it('an item this app version could not read comes down again after an app update, even though the download had moved past it', async () => {
  const { native, db } = await migratedDatabase();
  const noteId = '01930000-0009-7000-8000-0000000000aa';
  const notes = new Map<string, string>();

  const server = servingHistory([
    {
      itemId: noteId,
      changedAt: 1,
      key: SyncKey.parse('01930000-0009-7000-8000-0000000000ab'),
      body: { text: 'Bench next week', mood: 'keen' },
    },
  ]);

  // The older app's kind refuses a body with a field it doesn't know; the updated one reads it.
  function noteKind(readsMood: boolean): SyncKind {
    return {
      kind: 'note',
      load: async () => ({ status: 'gone' }),
      receive: async (_db, { itemId, body }) => {
        const note = (
          readsMood
            ? z.object({ text: z.string(), mood: z.string() })
            : z.strictObject({ text: z.string() })
        ).safeParse(body);

        if (!note.success) {
          return 'unreadable';
        }

        notes.set(itemId, note.data.text);

        return 'stored';
      },
    };
  }

  const older = createSyncRunner({
    db,
    userId: person,
    kinds: [noteKind(false)],
    upload: nothingToUpload,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  try {
    older.kick();
    await older.settled();
    older.stop();
    expect(notes.has(noteId)).toBe(false);

    const updated = createSyncRunner({
      db,
      userId: person,
      kinds: [noteKind(true)],
      upload: nothingToUpload,
      pull: server.pull,
      appVersion: '1.1.0',
      wakeUps: [],
    });

    updated.kick();
    await updated.settled();
    updated.stop();

    expect(notes.get(noteId)).toBe('Bench next week');
  } finally {
    native.close();
  }
});

it('a workout edited on another device replaces the copy on this phone the next time it is online', async () => {
  const { native, db } = await migratedDatabase();
  const server = lastWriteWinsServer();

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: server.upload,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  const store = createWorkoutStore(db, person);

  const original = serverWorkout(1, [
    { id: '01930000-0001-7000-8000-000000000003', reps: 5, weight: 100, unit: 'kg' },
  ]);

  try {
    server.edit(original);
    runner.kick();
    await runner.settled();
    server.edit({
      ...serverWorkout(1, [
        { id: '01930000-0001-7000-8000-000000000003', reps: 6, weight: 100, unit: 'kg' },
      ]),
      changedAt: original.changedAt + 1,
    });
    runner.kick();
    await runner.settled();

    expect(setsOf(await store.byId(WorkoutId.parse(original.itemId)))).toEqual([
      { reps: '6', weight: '100' },
    ]);
  } finally {
    runner.stop();
    native.close();
  }
});

it('when this phone and another device both edit a workout, each ends with the edit made last, whichever arrives first', async () => {
  const { native, db } = await migratedDatabase();
  const server = lastWriteWinsServer();

  const runner = createSyncRunner({
    db,
    userId: person,
    kinds: [workoutSyncKind],
    upload: server.upload,
    pull: server.pull,
    appVersion: '1.0.0',
    wakeUps: [],
  });

  const store = createWorkoutStore(db, person);

  const keptHere = serverWorkout(1, [
    { id: '01930000-0001-7000-8000-000000000003', reps: 5, weight: 100, unit: 'kg' },
  ]);

  const takenFromTablet = serverWorkout(2, [
    { id: '01930000-0002-7000-8000-000000000003', reps: 5, weight: 100, unit: 'kg' },
  ]);

  try {
    server.edit(keptHere);
    server.edit(takenFromTablet);
    runner.kick();
    await runner.settled();

    const now = Date.now();

    // The tablet edited the first workout a minute before this phone did, and the second a minute after.
    server.edit({
      ...serverWorkout(1, [
        { id: '01930000-0001-7000-8000-000000000003', reps: 1, weight: 1, unit: 'kg' },
      ]),
      changedAt: now - 60_000,
    });
    server.edit({
      ...serverWorkout(2, [
        { id: '01930000-0002-7000-8000-000000000003', reps: 9, weight: 90, unit: 'kg' },
      ]),
      changedAt: now + 60_000,
    });

    for (const id of [keptHere.itemId, takenFromTablet.itemId]) {
      const workout = await store.byId(WorkoutId.parse(id));

      if (workout === null) {
        throw new Error('The workout did not come down');
      }

      await store.save({
        ...workout,
        exercises: workout.exercises.map((exercise) => ({
          ...exercise,
          sets: exercise.sets.map((set) => ({ ...set, reps: '7' })),
        })),
      });
    }

    runner.kick();
    await runner.settled();

    expect(setsOf(await store.byId(WorkoutId.parse(keptHere.itemId)))).toEqual([
      { reps: '7', weight: '100' },
    ]);
    expect(setsOf(await store.byId(WorkoutId.parse(takenFromTablet.itemId)))).toEqual([
      { reps: '9', weight: '90' },
    ]);
    expect(server.stored.get(keptHere.itemId)?.body).toEqual(
      expect.objectContaining({
        exercises: [expect.objectContaining({ sets: [expect.objectContaining({ reps: 7 })] })],
      }),
    );
    expect(native.prepare('SELECT key FROM sync_outbox').all()).toEqual([]);
  } finally {
    runner.stop();
    native.close();
  }
});
