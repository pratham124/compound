import {
  RoutineBody,
  SyncBatch,
  SyncKey,
  SYNC_KIND_ROUTINE,
  UserId,
  type SyncChange,
} from '@compound/contracts';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState, type ReactNode } from 'react';
import { Pressable, Text } from 'react-native';
import { z } from 'zod';

import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { OutboxSync, OutboxSyncDeviceContext, type OutboxSyncDevice } from '../sync/OutboxSync.tsx';
import type { WakeUp } from '../sync/syncScheduler.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { Routine, RoutineDay } from './routine.ts';
import { RoutineStoreContext } from './RoutineStoreContext.ts';
import { AccountRoutines, useRoutines } from './RoutinesProvider.tsx';
import { createRoutineStore } from './routineStore.ts';
import { routineSyncKind } from './routineSyncKind.ts';

const ada = UserId.parse('01930000-0000-7000-8000-00000000000a');

// Expo installs Response as a lazy global; reading it at import time keeps loading expo/fetch out of the first test's timeout.
void globalThis.Response;

const kinds = [routineSyncKind];

function clientFor(id: string): ShellAuthClient {
  return {
    useSession: () => ({
      data: { user: { id, name: 'Test person', email: 'person@example.test' } },
      isPending: false,
    }),
    getCookie: async () => 'ada-session',
    signOut: async () => {},
  };
}

function RoutineSaver() {
  const routines = useRoutines();

  const names =
    routines.state.kind === 'ready'
      ? routines.state.routines.map((routine) => routine.name).join(', ') || 'None'
      : 'Loading';

  return (
    <>
      <Text>{names}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open"
        onPress={() => routines.openDraft()}
      >
        <Text>Open</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Name"
        onPress={() => routines.editDraft({ kind: 'name', name: 'Push pull' })}
      >
        <Text>Name</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Save"
        onPress={() => void routines.saveDraft()}
      >
        <Text>Save</Text>
      </Pressable>
    </>
  );
}

async function migratedDatabase() {
  const opened = openTestDatabase();

  await migrateLocalDatabase(opened.db);

  return opened;
}

const pushPull = Routine.parse({
  id: '01930000-0000-7000-8000-000000000031',
  name: 'Push pull',
  days: [
    { id: '01930000-0000-7000-8000-000000000032', name: 'Push', exercises: [] },
    { id: '01930000-0000-7000-8000-000000000033', name: 'Pull', exercises: [] },
  ],
});

const legs = RoutineDay.parse({
  id: '01930000-0000-7000-8000-000000000034',
  name: 'Legs',
  exercises: [
    {
      id: '01930000-0000-7000-8000-000000000035',
      exerciseId: 'Barbell_Squat',
      sets: 3,
      reps: 5,
    },
  ],
});

/** Saves the same workout's day to Push pull on every press, and lists the days the app shows. */
function DaySaver() {
  const { state, saveDay } = useRoutines();
  const [saves, setSaves] = useState(0);

  async function save() {
    if (await saveDay(legs, { kind: 'routine', id: pushPull.id })) {
      setSaves((count) => count + 1);
    }
  }

  const days =
    state.kind === 'ready'
      ? state.routines.flatMap((routine) => routine.days.map((day) => day.name)).join(', ')
      : state.kind;

  return (
    <>
      <Text>{`Days: ${days}`}</Text>
      <Text>{`Saves: ${saves}`}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Save day"
        onPress={() => void save()}
      >
        <Text>Save day</Text>
      </Pressable>
    </>
  );
}

function renderSyncedRoutines(
  db: ReturnType<typeof openTestDatabase>['db'],
  fetch: typeof globalThis.fetch,
  { children = <RoutineSaver />, wakeUps = [] }: { children?: ReactNode; wakeUps?: WakeUp[] } = {},
) {
  const openDb = async () => db;
  const openStore = async (id: string) => createRoutineStore(db, UserId.parse(id));
  const testDevice: OutboxSyncDevice = { appVersion: '1.0.0', wakeUps, fetch };

  return render(
    <OutboxSyncDeviceContext value={testDevice}>
      <AuthClientContext value={clientFor(ada)}>
        <OutboxSync kinds={kinds} openDatabase={openDb}>
          <RoutineStoreContext value={openStore}>
            <AccountRoutines userId={ada}>{children}</AccountRoutines>
          </RoutineStoreContext>
        </OutboxSync>
      </AuthClientContext>
    </OutboxSyncDeviceContext>,
  );
}

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = 'http://localhost:3000';
});

it('saving a routine while online uploads it straight away, with no other wake-up', async () => {
  const { native, db } = await migratedDatabase();
  const sent: { kind: string; itemId: string }[] = [];

  const fetch: typeof globalThis.fetch = async (_input, init) => {
    if (init?.method === 'GET') {
      return new Response(JSON.stringify({ items: [], cursor: null, more: false }));
    }

    const { changes } = SyncBatch.parse(JSON.parse(z.string().parse(init?.body)));

    sent.push(...changes.map((change) => ({ kind: change.kind, itemId: change.itemId })));

    return new Response(
      JSON.stringify({
        results: changes.map((change) => ({ key: change.key, outcome: 'applied' })),
      }),
    );
  };

  let rendered: Awaited<ReturnType<typeof renderSyncedRoutines>> | undefined;

  try {
    rendered = await renderSyncedRoutines(db, fetch);

    await screen.findByText('None');
    await fireEvent.press(screen.getByRole('button', { name: 'Open' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Name' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Push pull');

    await waitFor(() =>
      expect(sent).toEqual([{ kind: SYNC_KIND_ROUTINE, itemId: expect.any(String) }]),
    );
    await waitFor(() => expect(native.prepare('SELECT key FROM sync_outbox').all()).toEqual([]));
  } finally {
    await rendered?.unmount();
    native.close();
  }
});

it('a day saved offline, saved again, then uploaded twice because the first answer was lost, is in the routine once on the phone and the server', async () => {
  const { native, db } = await migratedDatabase();
  const store = createRoutineStore(db, ada);
  const server = new Map<string, SyncChange>();
  let network: 'offline' | 'answers lost' | 'online' = 'offline';
  let uploads = 0;
  let reconnect: () => void = () => {};

  const fetch: typeof globalThis.fetch = async (_input, init) => {
    if (network === 'offline') {
      throw new Error('Airplane mode');
    }

    if (init?.method === 'GET') {
      const items = [...server.values()].map(({ key, itemId, changedAt, body }) => ({
        key,
        itemId,
        changedAt,
        body,
      }));

      return new Response(JSON.stringify({ items, cursor: null, more: false }));
    }

    const { changes } = SyncBatch.parse(JSON.parse(z.string().parse(init?.body)));

    uploads += 1;

    const results = changes.map((change) => {
      const stored = server.get(change.itemId);
      const newer = stored === undefined || change.changedAt > stored.changedAt;

      if (newer) {
        server.set(change.itemId, change);
      }

      return { key: change.key, outcome: newer ? 'applied' : 'stale' };
    });

    if (network === 'answers lost') {
      throw new Error('The connection dropped');
    }

    return new Response(JSON.stringify({ results }));
  };

  const wakeUps: WakeUp[] = [
    (kick) => {
      reconnect = kick;

      return () => {};
    },
  ];

  let rendered: Awaited<ReturnType<typeof renderSyncedRoutines>> | undefined;

  try {
    await store.save(pushPull);
    rendered = await renderSyncedRoutines(db, fetch, { children: <DaySaver />, wakeUps });

    await screen.findByText('Days: Push, Pull');
    await fireEvent.press(screen.getByRole('button', { name: 'Save day' }));
    await screen.findByText('Saves: 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Save day' }));
    await screen.findByText('Saves: 2');
    expect(screen.getByText('Days: Push, Pull, Legs')).toBeTruthy();

    network = 'answers lost';
    reconnect();
    await waitFor(() => expect(uploads).toBe(1));

    network = 'online';
    reconnect();
    await waitFor(() => expect(native.prepare('SELECT key FROM sync_outbox').all()).toEqual([]));
    expect(uploads).toBeGreaterThan(1);

    const expected = [...pushPull.days, legs];

    expect([...server.keys()]).toEqual([pushPull.id]);
    expect(RoutineBody.parse(server.get(pushPull.id)?.body).days).toEqual(expected);
    expect(await store.list()).toEqual([{ ...pushPull, days: expected }]);
  } finally {
    await rendered?.unmount();
    native.close();
  }
});

it("shows a day already in the phone's database when it is saved again from a list that is out of date", async () => {
  const { native, db } = await migratedDatabase();
  const store = createRoutineStore(db, ada);

  const offline: typeof globalThis.fetch = async () => {
    throw new Error('Airplane mode');
  };

  let rendered: Awaited<ReturnType<typeof renderSyncedRoutines>> | undefined;

  try {
    await store.save(pushPull);
    rendered = await renderSyncedRoutines(db, offline, { children: <DaySaver /> });
    await screen.findByText('Days: Push, Pull');

    await store.save({ ...pushPull, days: [...pushPull.days, legs] });
    await fireEvent.press(screen.getByRole('button', { name: 'Save day' }));
    await screen.findByText('Saves: 1');
    expect(screen.getByText('Days: Push, Pull, Legs')).toBeTruthy();
  } finally {
    await rendered?.unmount();
    native.close();
  }
});

it('shows a downloaded routine in the routines list without restarting', async () => {
  const { native, db } = await migratedDatabase();
  let releaseDownload: () => void = () => {};

  const gate = new Promise<void>((resolve) => {
    releaseDownload = resolve;
  });

  const downloadedBody: RoutineBody = {
    name: 'Upper lower',
    currentSince: null,
    days: [{ id: '01930000-0000-7000-8000-000000000022', name: 'Upper', exercises: [] }],
  };

  const fetch: typeof globalThis.fetch = async (_input, init) => {
    if (init?.method === 'GET') {
      await gate;

      return new Response(
        JSON.stringify({
          items: [
            {
              itemId: '01930000-0000-7000-8000-000000000021',
              key: SyncKey.parse('01930000-0000-7000-8000-000000000023'),
              changedAt: 1000,
              body: downloadedBody,
            },
          ],
          cursor: '1.01930000-0000-7000-8000-000000000021',
          more: false,
        }),
      );
    }

    return new Response(JSON.stringify({ results: [] }));
  };

  let rendered: Awaited<ReturnType<typeof renderSyncedRoutines>> | undefined;

  try {
    rendered = await renderSyncedRoutines(db, fetch);

    await screen.findByText('None');
    releaseDownload();
    await screen.findByText('Upper lower');
    await waitFor(() =>
      expect(
        native.prepare("SELECT cursor FROM sync_cursors WHERE kind = 'routine'").all(),
      ).toHaveLength(1),
    );
  } finally {
    await rendered?.unmount();
    native.close();
  }
});
