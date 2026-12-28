import { SyncBatch, SyncKey, UserId } from '@compound/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { z } from 'zod';

import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { OutboxSync, OutboxSyncDeviceContext, type OutboxSyncDevice } from '../sync/OutboxSync.tsx';
import { noPersonalRecords } from '../workout/personalRecords.ts';
import { TrainHome } from '../workout/TrainHome.tsx';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { Routine } from './routine.ts';
import { RoutineStoreContext } from './RoutineStoreContext.ts';
import { AccountRoutines, RoutinesProvider, useRoutines } from './RoutinesProvider.tsx';
import { createRoutineStore, type RoutineStore } from './routineStore.ts';
import * as routineSyncKindModule from './routineSyncKind.ts';

void globalThis.Response;

const { routineSyncKind } = routineSyncKindModule;

const ada = UserId.parse('01930000-0000-7000-8000-00000000000a');
const grace = UserId.parse('01930000-0000-7000-8000-00000000000b');

const adasRoutine = Routine.parse({
  id: '01930000-0000-7000-8000-000000000011',
  name: 'Ada push',
  days: [{ id: '01930000-0000-7000-8000-000000000012', name: 'Push', exercises: [] }],
});

const gracesRoutine = Routine.parse({
  id: '01930000-0000-7000-8000-000000000021',
  name: 'Grace pull',
  days: [{ id: '01930000-0000-7000-8000-000000000022', name: 'Pull', exercises: [] }],
});

function deferred<T>() {
  let resolve: (value: T) => void = () => {};

  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

function clientFor(id: string | null): ShellAuthClient {
  return {
    useSession: () => ({
      data:
        id === null ? null : { user: { id, name: 'Test person', email: 'person@example.test' } },
      isPending: false,
    }),
    getCookie: async () => '',
    signOut: async () => {},
  };
}

function Harness() {
  const routines = useRoutines();

  const names =
    routines.state.kind === 'ready'
      ? routines.state.routines.map((routine) => routine.name).join(', ') || 'None'
      : routines.state.kind;

  return (
    <>
      <Text>{`List: ${names}`}</Text>
      <Text>{`Draft: ${routines.draft === null ? 'none' : routines.draft.name || 'unnamed'}`}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Reload" onPress={routines.reload}>
        <Text>Reload</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open draft"
        onPress={() => routines.openDraft()}
      >
        <Text>Open draft</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Name draft"
        onPress={() => routines.editDraft({ kind: 'name', name: 'Saved mid-reload' })}
      >
        <Text>Name draft</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Save draft"
        onPress={() => void routines.saveDraft()}
      >
        <Text>Save draft</Text>
      </Pressable>
    </>
  );
}

it('a stale reload finishing after saveDraft does not wipe the newly saved routine from state', async () => {
  const saved: Routine[] = [];
  let pendingReload: ReturnType<typeof deferred<Routine[]>> | null = null;
  let reads = 0;

  const store: RoutineStore = {
    list: async () => {
      reads += 1;

      if (reads === 2) {
        pendingReload = deferred<Routine[]>();

        return pendingReload.promise;
      }

      return [...saved];
    },
    save: async (routine) => {
      saved.push(routine);
    },
  };

  const rendered = await render(
    <RoutineStoreContext value={async () => store}>
      <AccountRoutines userId={ada}>
        <Harness />
      </AccountRoutines>
    </RoutineStoreContext>,
  );

  try {
    await screen.findByText('List: None');
    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(pendingReload).not.toBeNull());

    await fireEvent.press(screen.getByRole('button', { name: 'Open draft' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Name draft' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByText('List: Saved mid-reload');

    await act(async () => {
      pendingReload?.resolve([]);
      await Promise.resolve();
    });

    expect(screen.getByText('List: Saved mid-reload')).toBeTruthy();
  } finally {
    await rendered.unmount();
  }
});

it('recovers when opening routines fails, hiding No routines yet and disabling New routine until Retry succeeds', async () => {
  let fail = true;

  const openStore = async (): Promise<RoutineStore> => {
    if (fail) {
      throw new Error('disk locked');
    }

    return { list: async () => [adasRoutine], save: async () => {} };
  };

  function TrainWithRoutines() {
    const routines = useRoutines();

    return (
      <TrainHome
        starting={false}
        startingDay={null}
        disabled={false}
        onStart={() => {}}
        onStartDay={() => {}}
        routines={routines.state}
        onNewRoutine={() => {}}
        onOpenRoutine={() => {}}
        onRetryRoutines={routines.reload}
        past={{ kind: 'ready', workouts: [] }}
        onOpenPast={() => {}}
        onRetryPast={() => {}}
        records={noPersonalRecords}
        unit="kg"
        onOpenRecord={() => {}}
        onSeeAllRecords={() => {}}
      />
    );
  }

  const rendered = await render(
    <RoutineStoreContext value={openStore}>
      <AccountRoutines userId={ada}>
        <TrainWithRoutines />
      </AccountRoutines>
    </RoutineStoreContext>,
  );

  try {
    const retry = await screen.findByRole('button', { name: 'Could not open routines. Retry' });

    expect(screen.queryByRole('header', { name: 'No routines yet' })).toBeNull();
    expect(screen.getByRole('button', { name: 'New routine' })).toBeDisabled();

    fail = false;
    await fireEvent.press(retry);

    await screen.findByRole('button', { name: /^Ada push, active/ });
    expect(screen.getByRole('button', { name: 'New routine' })).not.toBeDisabled();
  } finally {
    await rendered.unmount();
  }
});

it('does not kick sync or clear the draft when store.save fails, and uploads once retry succeeds', async () => {
  process.env.EXPO_PUBLIC_API_URL = 'http://localhost:3000';
  const { db, native } = openTestDatabase();
  let gets = 0;
  const posts: string[] = [];

  const fetch: typeof globalThis.fetch = async (_input, init) => {
    if (init?.method === 'GET') {
      gets += 1;

      return new Response(JSON.stringify({ items: [], cursor: null, more: false }));
    }

    const { changes } = SyncBatch.parse(JSON.parse(z.string().parse(init?.body)));

    posts.push(...changes.map((change) => change.itemId));

    return new Response(
      JSON.stringify({
        results: changes.map((change) => ({ key: change.key, outcome: 'applied' })),
      }),
    );
  };

  const testDevice: OutboxSyncDevice = { appVersion: '1.0.0', wakeUps: [], fetch };
  const openDb = async () => db;
  let failSave = true;
  let rendered: Awaited<ReturnType<typeof render>> | undefined;

  try {
    await migrateLocalDatabase(db);
    const backing = createRoutineStore(db, ada);

    const flakyStore: RoutineStore = {
      list: () => backing.list(),
      save: async (routine) => {
        if (failSave) {
          throw new Error('disk full');
        }

        await backing.save(routine);
      },
    };

    rendered = await render(
      <OutboxSyncDeviceContext value={testDevice}>
        <AuthClientContext value={clientFor(ada)}>
          <OutboxSync kinds={[routineSyncKind]} openDatabase={openDb}>
            <RoutineStoreContext value={async () => flakyStore}>
              <AccountRoutines userId={ada}>
                <Harness />
              </AccountRoutines>
            </RoutineStoreContext>
          </OutboxSync>
        </AuthClientContext>
      </OutboxSyncDeviceContext>,
    );

    await screen.findByText('List: None');
    await waitFor(() => expect(gets).toBe(1));

    // Seed an already-queued routine so any stray kickSync() call immediately triggers a POST upload.
    await backing.save(adasRoutine);
    await fireEvent.press(screen.getByRole('button', { name: 'Open draft' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Name draft' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save draft' }));

    await act(async () => {
      await Promise.resolve();
    });
    expect(posts).toEqual([]);
    expect(screen.getByText('Draft: Saved mid-reload')).toBeTruthy();

    failSave = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByText('List: Saved mid-reload');
    await waitFor(() => expect(posts).toContain(adasRoutine.id));
  } finally {
    await rendered?.unmount();
    native.close();
  }
});

it("clears routines and draft on account switch or sign-out, ignores late reads and another account's downloads, and unsubscribes on unmount", async () => {
  const { db, native } = openTestDatabase();
  const slowAdaRead = deferred<Routine[]>();
  let adaReads = 0;
  let graceReads = 0;

  const openStore = async (id: string): Promise<RoutineStore> => ({
    list: async () => {
      if (id === ada) {
        adaReads += 1;

        return adaReads === 1 ? [adasRoutine] : slowAdaRead.promise;
      }

      graceReads += 1;

      return [gracesRoutine];
    },
    save: async () => {},
  });

  const ui = (id: string | null) => (
    <AuthClientContext value={clientFor(id)}>
      <RoutineStoreContext value={openStore}>
        <RoutinesProvider>
          <Harness />
        </RoutinesProvider>
      </RoutineStoreContext>
    </AuthClientContext>
  );

  const unsubscribes: jest.Mock[] = [];
  const realOnRoutineReceived = routineSyncKindModule.onRoutineReceived;

  const receivedSpy = jest
    .spyOn(routineSyncKindModule, 'onRoutineReceived')
    .mockImplementation((listener) => {
      const realUnsubscribe = realOnRoutineReceived(listener);
      const tracked = jest.fn(() => realUnsubscribe());

      unsubscribes.push(tracked);

      return tracked;
    });

  let rendered: Awaited<ReturnType<typeof render>> | undefined;

  try {
    await migrateLocalDatabase(db);
    rendered = await render(ui(ada));

    await screen.findByText('List: Ada push');
    await fireEvent.press(screen.getByRole('button', { name: 'Open draft' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Name draft' }));
    await screen.findByText('Draft: Saved mid-reload');

    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(adaReads).toBe(2));

    await rendered.rerender(ui(grace));
    await screen.findByText('List: Grace pull');
    expect(screen.getByText('Draft: none')).toBeTruthy();

    await act(async () => {
      slowAdaRead.resolve([adasRoutine]);
      await Promise.resolve();
    });
    expect(screen.getByText('List: Grace pull')).toBeTruthy();

    const graceReadsBefore = graceReads;
    const key = SyncKey.parse('01930000-0000-7000-8000-0000000000aa');

    await act(async () => {
      await routineSyncKind.receive(
        db,
        {
          userId: ada,
          itemId: adasRoutine.id,
          changedAt: 1000,
          key,
          body: { name: adasRoutine.name, days: adasRoutine.days },
        },
        { sql: '1', params: [] },
      );
    });
    expect(graceReads).toBe(graceReadsBefore);

    await rendered.rerender(ui(null));
    await screen.findByText('List: None');

    await rendered.unmount();
    rendered = undefined;

    expect(unsubscribes).toHaveLength(2);
    expect(unsubscribes.every((unsubscribe) => unsubscribe.mock.calls.length === 1)).toBe(true);
  } finally {
    await rendered?.unmount();
    receivedSpy.mockRestore();
    native.close();
  }
});
