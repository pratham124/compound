import {
  SyncBatch,
  SyncKey,
  SYNC_KIND_ROUTINE,
  UserId,
  type RoutineBody,
} from '@compound/contracts';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { z } from 'zod';

import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { OutboxSync, OutboxSyncDeviceContext, type OutboxSyncDevice } from '../sync/OutboxSync.tsx';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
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

function renderSyncedRoutines(
  db: ReturnType<typeof openTestDatabase>['db'],
  fetch: typeof globalThis.fetch,
) {
  const openDb = async () => db;
  const openStore = async (id: string) => createRoutineStore(db, UserId.parse(id));
  const testDevice: OutboxSyncDevice = { appVersion: '1.0.0', wakeUps: [], fetch };

  return render(
    <OutboxSyncDeviceContext value={testDevice}>
      <AuthClientContext value={clientFor(ada)}>
        <OutboxSync kinds={kinds} openDatabase={openDb}>
          <RoutineStoreContext value={openStore}>
            <AccountRoutines userId={ada}>
              <RoutineSaver />
            </AccountRoutines>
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

it('shows a downloaded routine in the routines list without restarting', async () => {
  const { native, db } = await migratedDatabase();
  let releaseDownload: () => void = () => {};

  const gate = new Promise<void>((resolve) => {
    releaseDownload = resolve;
  });

  const downloadedBody: RoutineBody = {
    name: 'Upper lower',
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
