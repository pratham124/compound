import { SyncBatch, SyncKey, UserId } from '@compound/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { z } from 'zod';

import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { OutboxSync, OutboxSyncDeviceContext, type OutboxSyncDevice } from '../sync/OutboxSync.tsx';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { CustomExercise } from './customExercise.ts';
import { createCustomExerciseStore, type CustomExerciseStore } from './customExerciseStore.ts';
import { CustomExerciseStoreContext } from './CustomExerciseStoreContext.ts';
import {
  CustomExercisesProvider,
  useCatalogue,
  useCustomExercises,
} from './CustomExercisesProvider.tsx';
import { customExerciseSyncKind } from './customExerciseSyncKind.ts';

void globalThis.Response;

const ada = UserId.parse('01930000-0000-7000-8000-00000000000a');
const grace = UserId.parse('01930000-0000-7000-8000-00000000000b');

function exercise(id: string, name: string) {
  return CustomExercise.parse({ id, name, primaryMuscle: 'chest', equipment: 'cable' });
}

const adasPress = exercise('01930000-0000-7000-8000-000000000011', "Ada's press");
const adasFly = exercise('01930000-0000-7000-8000-000000000012', "Ada's fly");
const gracesPress = exercise('01930000-0000-7000-8000-000000000021', "Grace's press");

function clientFor(id: string): ShellAuthClient {
  return {
    useSession: () => ({
      data: { user: { id, name: 'Test person', email: 'person@example.test' } },
      isPending: false,
    }),
    getCookie: async () => '',
    signOut: async () => {},
  };
}

function Harness() {
  const catalogue = useCatalogue();
  const { failed, reload, save } = useCustomExercises();

  const own = [adasPress, adasFly, gracesPress].flatMap(({ id }) => catalogue.find(id)?.name ?? []);

  return (
    <>
      <Text>{`Own: ${own.join(', ') || 'none'}`}</Text>
      <Text>{failed ? 'Could not read' : 'Read'}</Text>
      <Pressable accessibilityRole="button" onPress={reload}>
        <Text>Reload</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => void save(adasPress)}>
        <Text>Save press</Text>
      </Pressable>
    </>
  );
}

const download = (userId: UserId, { id, ...body }: CustomExercise) => ({
  userId,
  itemId: id,
  changedAt: 1000,
  key: SyncKey.parse('01930000-0000-7000-8000-0000000000aa'),
  body,
});

const always = { sql: '1', params: [] };

it("adds a downloaded exercise to its owner's catalogue, and never reads or shows it for the person signed in after them", async () => {
  const { db, native } = openTestDatabase();
  const reads: string[] = [];
  let slowRead: Promise<void> | null = null;

  const openStore = async (id: string): Promise<CustomExerciseStore> => {
    const store = createCustomExerciseStore(db, UserId.parse(id));

    return {
      ...store,
      list: async () => {
        reads.push(id);
        await slowRead;

        return store.list();
      },
    };
  };

  const ui = (id: string) => (
    <AuthClientContext value={clientFor(id)}>
      <CustomExerciseStoreContext value={openStore}>
        <CustomExercisesProvider>
          <Harness />
        </CustomExercisesProvider>
      </CustomExerciseStoreContext>
    </AuthClientContext>
  );

  let rendered: Awaited<ReturnType<typeof render>> | undefined;

  try {
    await migrateLocalDatabase(db);
    await createCustomExerciseStore(db, grace).save(gracesPress);
    rendered = await render(ui(ada));
    await screen.findByText('Own: none');

    await act(async () => {
      await customExerciseSyncKind.receive(db, download(ada, adasPress), always);
    });
    await screen.findByText("Own: Ada's press");

    let finishSlowRead = () => {};

    slowRead = new Promise((resolve) => {
      finishSlowRead = resolve;
    });
    await act(async () => {
      await customExerciseSyncKind.receive(db, download(ada, adasFly), always);
    });
    slowRead = null;
    await rendered.rerender(ui(grace));
    await screen.findByText("Own: Grace's press");
    await act(async () => finishSlowRead());
    expect(screen.getByText("Own: Grace's press")).toBeTruthy();

    reads.length = 0;
    await act(async () => {
      await customExerciseSyncKind.receive(db, download(ada, adasFly), always);
    });
    expect(reads).toEqual([]);

    await rendered.unmount();
    rendered = undefined;
    await customExerciseSyncKind.receive(db, download(grace, gracesPress), always);
    expect(reads).toEqual([]);
  } finally {
    await rendered?.unmount();
    native.close();
  }
});

it.each([
  ['finds nothing', async (): Promise<CustomExercise[]> => []],
  [
    'fails',
    async (): Promise<CustomExercise[]> => {
      throw new Error('disk I/O error');
    },
  ],
])(
  'keeps a saved exercise when an earlier read finishes after the save and %s',
  async (_, lateResult) => {
    const saved: CustomExercise[] = [];
    let finishEarlierRead = () => {};

    const earlierRead = new Promise<void>((resolve) => {
      finishEarlierRead = resolve;
    });

    let nextRead: (() => Promise<CustomExercise[]>) | null = null;

    const store: CustomExerciseStore = {
      list: async () => {
        const read = nextRead;

        nextRead = null;

        return read === null ? [...saved] : read();
      },
      save: async (exerciseToSave) => {
        saved.push(exerciseToSave);
      },
    };

    const openStore = async () => store;

    const rendered = await render(
      <AuthClientContext value={clientFor(ada)}>
        <CustomExerciseStoreContext value={openStore}>
          <CustomExercisesProvider>
            <Harness />
          </CustomExercisesProvider>
        </CustomExerciseStoreContext>
      </AuthClientContext>,
    );

    try {
      nextRead = async () => {
        await earlierRead;

        return lateResult();
      };

      await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
      expect(nextRead).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Save press' }));
      await screen.findByText("Own: Ada's press");

      await act(async () => finishEarlierRead());

      expect(screen.getByText("Own: Ada's press")).toBeTruthy();
      expect(screen.getByText('Read')).toBeTruthy();
    } finally {
      await rendered.unmount();
    }
  },
);

it('keeps the exercises already on the phone when a new one is saved before they have been read', async () => {
  const onPhone = [adasFly];
  let finishFirstRead = () => {};

  const firstRead = new Promise<void>((resolve) => {
    finishFirstRead = resolve;
  });

  let reads = 0;

  const store: CustomExerciseStore = {
    list: async () => {
      const found = [...onPhone];

      reads += 1;

      if (reads === 1) {
        await firstRead;
      }

      return found;
    },
    save: async (exerciseToSave) => {
      onPhone.push(exerciseToSave);
    },
  };

  const openStore = async () => store;

  const rendered = await render(
    <AuthClientContext value={clientFor(ada)}>
      <CustomExerciseStoreContext value={openStore}>
        <CustomExercisesProvider>
          <Harness />
        </CustomExercisesProvider>
      </CustomExerciseStoreContext>
    </AuthClientContext>,
  );

  try {
    await fireEvent.press(screen.getByRole('button', { name: 'Save press' }));
    await act(async () => finishFirstRead());

    expect(screen.getByText("Own: Ada's press, Ada's fly")).toBeTruthy();

    // Everything is known by now, so another save has nothing to read.
    const readsBefore = reads;

    await fireEvent.press(screen.getByRole('button', { name: 'Save press' }));
    expect(reads).toBe(readsBefore);
  } finally {
    await rendered.unmount();
  }
});

/** A sync server with nothing to send down, that takes every upload. */
function emptySyncServer() {
  const uploaded: string[] = [];
  const server = { uploaded, downloads: 0 };

  const fetch: typeof globalThis.fetch = async (_input, init) => {
    if (init?.method === 'GET') {
      server.downloads += 1;

      return new Response(JSON.stringify({ items: [], cursor: null, more: false }));
    }

    const { changes } = SyncBatch.parse(JSON.parse(z.string().parse(init?.body)));

    uploaded.push(...changes.map((change) => change.itemId));

    return new Response(
      JSON.stringify({
        results: changes.map((change) => ({ key: change.key, outcome: 'applied' })),
      }),
    );
  };

  const device: OutboxSyncDevice = { appVersion: '1.0.0', wakeUps: [], fetch };

  return { server, device };
}

const kinds = [customExerciseSyncKind];

it("leaves the next person's sync alone when a save finishes after they have signed in", async () => {
  process.env.EXPO_PUBLIC_API_URL = 'http://localhost:3000';
  const { db, native } = openTestDatabase();
  const { server, device } = emptySyncServer();
  const openDatabase = async () => db;
  let finishSaving = () => {};

  const slowDisk = new Promise<void>((resolve) => {
    finishSaving = resolve;
  });

  const openStore = async (id: string): Promise<CustomExerciseStore> => {
    const store = createCustomExerciseStore(db, UserId.parse(id));

    return {
      ...store,
      save: async (saved) => {
        await slowDisk;
        await store.save(saved);
      },
    };
  };

  const ui = (id: string) => (
    <OutboxSyncDeviceContext value={device}>
      <AuthClientContext value={clientFor(id)}>
        <OutboxSync kinds={kinds} openDatabase={openDatabase}>
          <CustomExerciseStoreContext value={openStore}>
            <CustomExercisesProvider>
              <Harness />
            </CustomExercisesProvider>
          </CustomExerciseStoreContext>
        </OutboxSync>
      </AuthClientContext>
    </OutboxSyncDeviceContext>
  );

  let rendered: Awaited<ReturnType<typeof render>> | undefined;

  try {
    await migrateLocalDatabase(db);
    rendered = await render(ui(ada));
    await waitFor(() => expect(server.downloads).toBe(1));
    await fireEvent.press(screen.getByRole('button', { name: 'Save press' }));
    await rendered.rerender(ui(grace));
    await waitFor(() => expect(server.downloads).toBe(2));

    await act(async () => finishSaving());
    await waitFor(async () =>
      expect(await createCustomExerciseStore(db, ada).list()).toEqual([adasPress]),
    );
    await act(async () => {});

    expect(server).toEqual({ uploaded: [], downloads: 2 });
    expect(screen.getByText('Own: none')).toBeTruthy();
  } finally {
    await rendered?.unmount();
    native.close();
  }
});

it('uploads only once a save has succeeded, and still uploads and shows it when the list cannot be read', async () => {
  process.env.EXPO_PUBLIC_API_URL = 'http://localhost:3000';
  const { db, native } = openTestDatabase();
  const { server, device } = emptySyncServer();
  const { uploaded } = server;
  let failSave = true;
  let failList = false;

  const openDatabase = async () => db;
  const store = createCustomExerciseStore(db, ada);

  const openStore = async (): Promise<CustomExerciseStore> => ({
    list: async () => {
      if (failList) {
        throw new Error('disk I/O error');
      }

      return store.list();
    },
    save: async (saved) => {
      if (failSave) {
        throw new Error('disk full');
      }

      await store.save(saved);
    },
  });

  let rendered: Awaited<ReturnType<typeof render>> | undefined;

  try {
    await migrateLocalDatabase(db);
    rendered = await render(
      <OutboxSyncDeviceContext value={device}>
        <AuthClientContext value={clientFor(ada)}>
          <OutboxSync kinds={kinds} openDatabase={openDatabase}>
            <CustomExerciseStoreContext value={openStore}>
              <CustomExercisesProvider>
                <Harness />
              </CustomExercisesProvider>
            </CustomExerciseStoreContext>
          </OutboxSync>
        </AuthClientContext>
      </OutboxSyncDeviceContext>,
    );
    await waitFor(() => expect(server.downloads).toBe(1));

    // Already queued, so a kick after the failed save would upload it.
    await store.save(adasFly);
    await fireEvent.press(screen.getByRole('button', { name: 'Save press' }));
    expect(uploaded).toEqual([]);

    failSave = false;
    failList = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    await screen.findByText('Could not read');
    await fireEvent.press(screen.getByRole('button', { name: 'Save press' }));
    await screen.findByText("Own: Ada's press");
    await waitFor(() => expect(uploaded).toEqual([adasFly.id, adasPress.id]));
  } finally {
    await rendered?.unmount();
    native.close();
  }
});
