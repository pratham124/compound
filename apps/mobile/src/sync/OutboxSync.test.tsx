import { SyncBatch, SyncKey, UserId, type SyncPulledItem } from '@compound/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { NetworkState } from 'expo-network';
import { Pressable, Text } from 'react-native';
import { z } from 'zod';

import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { Workout, WorkoutId } from '../workout/workout.ts';
import { AccountWorkouts, useWorkouts } from '../workout/WorkoutProvider.tsx';
import { WorkoutStoreContext } from '../workout/WorkoutStoreContext.ts';
import { createWorkoutStore } from '../workout/workoutStore.ts';
import { workoutSyncKind } from '../workout/workoutSyncKind.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { OutboxSync, OutboxSyncDeviceContext, type OutboxSyncDevice } from './OutboxSync.tsx';
import { whenConnected } from './wakeUps.ts';

const ada = UserId.parse('01930000-0000-7000-8000-00000000000a');
const grace = UserId.parse('01930000-0000-7000-8000-00000000000b');

// Expo installs fetch/Response/Headers as lazy globals; reading them at import time keeps loading expo/fetch out of the first test's timeout.
void [globalThis.Response, globalThis.Headers];

const kinds = [workoutSyncKind];

const finished = Workout.parse({
  id: '01930000-0000-7000-8000-000000000001',
  startedAt: 0,
  finishedAt: 60_000,
  exercises: [],
});

function clientFor(id: string, getCookie: () => Promise<string>): ShellAuthClient {
  return {
    useSession: () => ({
      data: { user: { id, name: 'Test person', email: 'person@example.test' } },
      isPending: false,
    }),
    getCookie,
    signOut: async () => {},
  };
}

/** A server that answers every change applied, has nothing to send down, and remembers which cookie sent which items. */
function fakeServer() {
  const sent: { cookie: string; itemIds: string[] }[] = [];

  const fetch: typeof globalThis.fetch = async (_input, init) => {
    const headers = new Headers(init?.headers);

    if (init?.method === 'GET') {
      return new Response(JSON.stringify({ items: [], cursor: null, more: false }));
    }

    const { changes } = SyncBatch.parse(JSON.parse(z.string().parse(init?.body)));

    sent.push({
      cookie: headers.get('cookie') ?? '',
      itemIds: changes.map((change) => change.itemId),
    });

    return new Response(
      JSON.stringify({
        results: changes.map((change) => ({ key: change.key, outcome: 'applied' })),
      }),
    );
  };

  return { sent, fetch };
}

function pause(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(() => resolve(), ms);
  });
}

async function migratedDatabase() {
  const opened = openTestDatabase();

  await migrateLocalDatabase(opened.db);

  return opened;
}

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = 'http://localhost:3000';
});

it("switching account while the upload reads the cookie never sends the first person's workout under the second person's cookie", async () => {
  const { native, db } = await migratedDatabase();
  const openDb = async () => db;
  const server = fakeServer();
  let releaseCookie: (cookie: string) => void = () => {};

  const cookie = new Promise<string>((resolve) => {
    releaseCookie = resolve;
  });

  let cookieAsked = false;

  const askCookie = async () => {
    cookieAsked = true;

    return cookie;
  };

  const testDevice: OutboxSyncDevice = { appVersion: '1.0.0', wakeUps: [], fetch: server.fetch };

  let rendered: Awaited<ReturnType<typeof render>> | undefined;

  try {
    await createWorkoutStore(db, ada).save(finished);

    rendered = await render(
      <OutboxSyncDeviceContext value={testDevice}>
        <AuthClientContext value={clientFor(ada, askCookie)}>
          <OutboxSync kinds={kinds} openDatabase={openDb}>
            <Text>App</Text>
          </OutboxSync>
        </AuthClientContext>
      </OutboxSyncDeviceContext>,
    );

    await waitFor(() => expect(cookieAsked).toBe(true));
    await rendered.rerender(
      <OutboxSyncDeviceContext value={testDevice}>
        <AuthClientContext value={clientFor(grace, askCookie)}>
          <OutboxSync kinds={kinds} openDatabase={openDb}>
            <Text>App</Text>
          </OutboxSync>
        </AuthClientContext>
      </OutboxSyncDeviceContext>,
    );
    await act(async () => {
      releaseCookie('grace-session');
    });

    await waitFor(() =>
      expect(server.sent.flatMap(({ itemIds }) => itemIds)).not.toContain(finished.id),
    );
    expect(native.prepare('SELECT user_id, item_id FROM sync_outbox').all()).toEqual([
      { user_id: ada, item_id: finished.id },
    ]);
  } finally {
    await rendered?.unmount();
    native.close();
  }
});

function Finisher() {
  const workouts = useWorkouts();

  return (
    <>
      <Text>
        {workouts.state.kind === 'ready'
          ? workouts.state.active === null
            ? 'Idle'
            : 'Active'
          : 'Loading'}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Start"
        onPress={() => void workouts.start()}
      >
        <Text>Start</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Finish"
        onPress={() => void workouts.finish()}
      >
        <Text>Finish</Text>
      </Pressable>
    </>
  );
}

it('finishing a workout while online uploads it straight away, with no other wake-up', async () => {
  const { native, db } = await migratedDatabase();
  const openDb = async () => db;
  const server = fakeServer();
  const testDevice: OutboxSyncDevice = { appVersion: '1.0.0', wakeUps: [], fetch: server.fetch };
  const open = async (id: string) => createWorkoutStore(db, UserId.parse(id));

  let rendered: Awaited<ReturnType<typeof render>> | undefined;

  try {
    rendered = await render(
      <OutboxSyncDeviceContext value={testDevice}>
        <AuthClientContext value={clientFor(ada, async () => 'ada-session')}>
          <OutboxSync kinds={kinds} openDatabase={openDb}>
            <WorkoutStoreContext value={open}>
              <AccountWorkouts userId={ada}>
                <Finisher />
              </AccountWorkouts>
            </WorkoutStoreContext>
          </OutboxSync>
        </AuthClientContext>
      </OutboxSyncDeviceContext>,
    );

    await screen.findByText('Idle');
    await fireEvent.press(screen.getByRole('button', { name: 'Start' }));
    await screen.findByText('Active');
    await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
    await screen.findByText('Idle');

    await waitFor(() =>
      expect(server.sent).toEqual([{ cookie: 'ada-session', itemIds: [expect.any(String)] }]),
    );
    await waitFor(() => expect(native.prepare('SELECT key FROM sync_outbox').all()).toEqual([]));
  } finally {
    await rendered?.unmount();
    native.close();
  }
});

/** A stand-in for expo-network's listener that the test can report connection changes through. */
function fakeNetwork() {
  const listeners = new Set<(state: NetworkState) => void>();

  return {
    addListener: (listener: (state: NetworkState) => void) => {
      listeners.add(listener);

      return {
        remove: () => {
          listeners.delete(listener);
        },
      };
    },
    listening: () => listeners.size,
    report: (state: NetworkState) => {
      for (const listener of listeners) {
        listener(state);
      }
    },
  };
}

it('the phone reporting it is connected again starts an upload; a report that it is still offline does not', async () => {
  const { native, db } = await migratedDatabase();
  const openDb = async () => db;
  const server = fakeServer();
  const network = fakeNetwork();
  let online = false;
  let attempts = 0;

  const fetch: typeof globalThis.fetch = async (input, init) => {
    attempts += init?.method === 'POST' ? 1 : 0;

    if (!online) {
      throw new TypeError('Network request failed');
    }

    return server.fetch(input, init);
  };

  const testDevice: OutboxSyncDevice = {
    appVersion: '1.0.0',
    wakeUps: [whenConnected(network.addListener)],
    fetch,
  };

  let rendered: Awaited<ReturnType<typeof render>> | undefined;

  try {
    await createWorkoutStore(db, ada).save(finished);
    rendered = await render(
      <OutboxSyncDeviceContext value={testDevice}>
        <AuthClientContext value={clientFor(ada, async () => 'ada-session')}>
          <OutboxSync kinds={kinds} openDatabase={openDb}>
            <Text>App</Text>
          </OutboxSync>
        </AuthClientContext>
      </OutboxSyncDeviceContext>,
    );
    await waitFor(() => expect(attempts).toBe(1));

    await act(async () => {
      network.report({ isConnected: false, isInternetReachable: false });
    });
    await act(async () => {
      await pause(50);
    });
    online = true;
    await act(async () => {
      network.report({ isConnected: true, isInternetReachable: true });
    });

    await waitFor(() => expect(native.prepare('SELECT key FROM sync_outbox').all()).toEqual([]));
    expect(attempts).toBe(2);
    expect(server.sent).toEqual([{ cookie: 'ada-session', itemIds: [finished.id] }]);
  } finally {
    await rendered?.unmount();
    native.close();
  }
});

it("after sign-out a wake-up uploads nothing, even with the signed-out person's workout still queued", async () => {
  const { native, db } = await migratedDatabase();
  const openDb = async () => db;
  const server = fakeServer();
  const network = fakeNetwork();
  let cookieReads = 0;

  const testDevice: OutboxSyncDevice = {
    appVersion: '1.0.0',
    wakeUps: [whenConnected(network.addListener)],
    fetch: server.fetch,
  };

  const signedOut: ShellAuthClient = {
    useSession: () => ({ data: null, isPending: false }),
    getCookie: async () => '',
    signOut: async () => {},
  };

  const ui = (client: ShellAuthClient) => (
    <OutboxSyncDeviceContext value={testDevice}>
      <AuthClientContext value={client}>
        <OutboxSync kinds={kinds} openDatabase={openDb}>
          <Text>App</Text>
        </OutboxSync>
      </AuthClientContext>
    </OutboxSyncDeviceContext>
  );

  let rendered: Awaited<ReturnType<typeof render>> | undefined;

  try {
    const readCookie = async () => {
      cookieReads += 1;

      return 'ada-session';
    };

    rendered = await render(ui(clientFor(ada, readCookie)));

    await waitFor(() => expect(network.listening()).toBe(1));
    await waitFor(() => expect(cookieReads).toBe(1));
    await rendered.rerender(ui(signedOut));

    await createWorkoutStore(db, ada).save(finished);

    await act(async () => {
      network.report({ isConnected: true, isInternetReachable: true });
    });
    await act(async () => {
      await pause(50);
    });

    expect(cookieReads).toBe(1);
    expect(server.sent).toEqual([]);
    expect(native.prepare('SELECT item_id FROM sync_outbox').all()).toEqual([
      { item_id: finished.id },
    ]);
  } finally {
    await rendered?.unmount();
    native.close();
  }
});

it('a workout finished after the phone clock was moved back before its start still uploads instead of being rejected', async () => {
  const { native, db } = await migratedDatabase();
  const openDb = async () => db;
  const server = fakeServer();
  const testDevice: OutboxSyncDevice = { appVersion: '1.0.0', wakeUps: [], fetch: server.fetch };
  const open = async (id: string) => createWorkoutStore(db, UserId.parse(id));
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 10, 20, 18));

  let rendered: Awaited<ReturnType<typeof render>> | undefined;

  try {
    rendered = await render(
      <OutboxSyncDeviceContext value={testDevice}>
        <AuthClientContext value={clientFor(ada, async () => 'ada-session')}>
          <OutboxSync kinds={kinds} openDatabase={openDb}>
            <WorkoutStoreContext value={open}>
              <AccountWorkouts userId={ada}>
                <Finisher />
              </AccountWorkouts>
            </WorkoutStoreContext>
          </OutboxSync>
        </AuthClientContext>
      </OutboxSyncDeviceContext>,
    );

    await screen.findByText('Idle');
    await fireEvent.press(screen.getByRole('button', { name: 'Start' }));
    await screen.findByText('Active');
    clock.mockReturnValue(Date.UTC(2026, 10, 20, 17));
    await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
    await screen.findByText('Idle');

    await waitFor(() =>
      expect(server.sent).toEqual([{ cookie: 'ada-session', itemIds: [expect.any(String)] }]),
    );
    await waitFor(() => expect(native.prepare('SELECT key FROM sync_outbox').all()).toEqual([]));
  } finally {
    await rendered?.unmount();
    clock.mockRestore();
    native.close();
  }
});

it('a database that fails to open is reported, not swallowed, and the report names neither person nor id', async () => {
  const failure = new Error('disk I/O error');
  const reported = jest.spyOn(console, 'error').mockImplementation(() => {});

  const testDevice: OutboxSyncDevice = {
    appVersion: '1.0.0',
    wakeUps: [],
    fetch: fakeServer().fetch,
  };

  const failingOpen = async () => {
    throw failure;
  };

  try {
    await render(
      <OutboxSyncDeviceContext value={testDevice}>
        <AuthClientContext value={clientFor(ada, async () => 'ada-session')}>
          <OutboxSync kinds={kinds} openDatabase={failingOpen}>
            <Text>App</Text>
          </OutboxSync>
        </AuthClientContext>
      </OutboxSyncDeviceContext>,
    );

    await waitFor(() =>
      expect(reported).toHaveBeenCalledWith(
        expect.stringContaining('Outbox sync could not start'),
        failure,
      ),
    );
    expect(JSON.stringify(reported.mock.calls.map(([message]) => message))).not.toContain(ada);
  } finally {
    reported.mockRestore();
  }
});

/** A server holding workouts other devices uploaded: it sends down those after the cursor, and records each download's cursor and cookie. */
function serverWithHistory() {
  const history: SyncPulledItem[] = [];
  const downloads: { cookie: string; after: string | null; itemIds: string[] }[] = [];

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(z.string().parse(input));
    const after = url.searchParams.get('after');
    const from = after === null ? 0 : Number(after.split('.')[0]);
    const items = history.slice(from);
    const last = items.at(-1);

    downloads.push({
      cookie: new Headers(init?.headers).get('cookie') ?? '',
      after,
      itemIds: items.map((item) => item.itemId),
    });

    return new Response(
      JSON.stringify({
        items,
        cursor: last === undefined ? after : `${history.length}.${last.itemId}`,
        more: false,
      }),
    );
  };

  function add(n: number) {
    history.push({
      itemId: `01930000-0000-7000-8000-00000000010${n}`,
      changedAt: n,
      key: SyncKey.parse(`01930000-0000-7000-8000-00000000020${n}`),
      body: { startedAt: 0, finishedAt: 60_000, exercises: [] },
    });

    return WorkoutId.parse(`01930000-0000-7000-8000-00000000010${n}`);
  }

  return { fetch, add, downloads };
}

it('downloads by itself when the app opens online and when the connection comes back, asking only for what changed since last time', async () => {
  const { native, db } = await migratedDatabase();
  const openDb = async () => db;
  const server = serverWithHistory();
  const network = fakeNetwork();
  const store = createWorkoutStore(db, ada);
  let online = true;

  const fetch: typeof globalThis.fetch = async (input, init) => {
    if (!online) {
      throw new TypeError('Network request failed');
    }

    return server.fetch(input, init);
  };

  const testDevice: OutboxSyncDevice = {
    appVersion: '1.0.0',
    wakeUps: [whenConnected(network.addListener)],
    fetch,
  };

  const ui = () => (
    <OutboxSyncDeviceContext value={testDevice}>
      <AuthClientContext value={clientFor(ada, async () => 'ada-session')}>
        <OutboxSync kinds={kinds} openDatabase={openDb}>
          <Text>App</Text>
        </OutboxSync>
      </AuthClientContext>
    </OutboxSyncDeviceContext>
  );

  try {
    const first = server.add(1);
    const opened = await render(ui());

    await waitFor(async () => expect(await store.byId(first)).not.toBeNull());
    await opened.unmount();

    const second = server.add(2);
    const reopened = await render(ui());

    await waitFor(async () => expect(await store.byId(second)).not.toBeNull());

    online = false;
    const third = server.add(3);

    await act(async () => {
      network.report({ isConnected: true, isInternetReachable: true });
    });
    await act(async () => {
      await pause(50);
    });
    expect(await store.byId(third)).toBeNull();

    online = true;
    await act(async () => {
      network.report({ isConnected: true, isInternetReachable: true });
    });
    await waitFor(async () => expect(await store.byId(third)).not.toBeNull());
    await reopened.unmount();

    expect(server.downloads).toEqual([
      { cookie: 'ada-session', after: null, itemIds: [first] },
      { cookie: 'ada-session', after: `1.${first}`, itemIds: [second] },
      { cookie: 'ada-session', after: `2.${second}`, itemIds: [third] },
    ]);
  } finally {
    native.close();
  }
});

it('after an account switch on the same phone, the next person downloads only their own workouts, from their own start, into their own account', async () => {
  const { native, db } = await migratedDatabase();
  const openDb = async () => db;
  const adas = serverWithHistory();
  const graces = serverWithHistory();
  const adaWorkout = adas.add(1);
  const graceWorkout = graces.add(2);

  // Each session's download sees only that person's workouts, as the server sends them.
  const fetch: typeof globalThis.fetch = async (input, init) =>
    (new Headers(init?.headers).get('cookie') === 'ada-session' ? adas : graces).fetch(input, init);

  const testDevice: OutboxSyncDevice = { appVersion: '1.0.0', wakeUps: [], fetch };

  const ui = (client: ShellAuthClient) => (
    <OutboxSyncDeviceContext value={testDevice}>
      <AuthClientContext value={client}>
        <OutboxSync kinds={kinds} openDatabase={openDb}>
          <Text>App</Text>
        </OutboxSync>
      </AuthClientContext>
    </OutboxSyncDeviceContext>
  );

  try {
    const rendered = await render(ui(clientFor(ada, async () => 'ada-session')));

    await waitFor(async () =>
      expect(await createWorkoutStore(db, ada).byId(adaWorkout)).not.toBeNull(),
    );
    await rendered.rerender(ui(clientFor(grace, async () => 'grace-session')));
    await waitFor(async () =>
      expect(await createWorkoutStore(db, grace).byId(graceWorkout)).not.toBeNull(),
    );
    await rendered.unmount();

    expect(graces.downloads.map(({ after }) => after)).toEqual([null]);
    expect(native.prepare('SELECT id, user_id FROM workouts ORDER BY id').all()).toEqual([
      { id: adaWorkout, user_id: ada },
      { id: graceWorkout, user_id: grace },
    ]);
  } finally {
    native.close();
  }
});
