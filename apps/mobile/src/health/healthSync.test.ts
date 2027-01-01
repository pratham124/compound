import { HealthUpload, Me, UserId } from '@compound/contracts';
import type { NetworkState } from 'expo-network';
import { AppState, type AppStateStatus } from 'react-native';

import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { watchPhone } from '../sync/wakeUps.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { fakeAppleHealth } from './fakeAppleHealth.ts';
import { createHealthApi, type HealthApi, type UploadAnswer } from './healthApi.ts';
import { createHealthSource } from './healthSource.ts';
import { createHealthSync, type HealthSyncOptions } from './healthSync.ts';
import { createHealthSyncStore } from './healthSyncStore.ts';

const ada = UserId.parse('00000000-0000-4000-8000-000000000001');
const grace = UserId.parse('00000000-0000-4000-8000-000000000002');

const SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis';
const RESTING = 'HKQuantityTypeIdentifierRestingHeartRate';
const HRV = 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN';
const STEPS = 'HKQuantityTypeIdentifierStepCount';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 28, 14, 30);

let stopSync = () => {};

type World = {
  now: number;
  online: boolean;
  /** Who is signed in, or 'locked' when the Keychain can't be read. */
  session: UserId | null | 'locked';
  refuse: (upload: HealthUpload) => boolean;
  /** The server answers every upload with a 401. */
  sessionExpired: boolean;
};

/** One phone with its own Apple Health and database, and a server that keeps every upload it accepts. */
async function phoneWithServer({
  pageSize = 250,
  api,
  triggers = { wakeUps: [], canRetry: () => true, isOffline: () => false },
}: {
  pageSize?: number;
  api?: Pick<HealthApi, 'whoIs' | 'upload'>;
  triggers?: Pick<HealthSyncOptions, 'wakeUps' | 'canRetry' | 'isOffline'>;
} = {}) {
  const { db } = openTestDatabase();
  const health = fakeAppleHealth();
  const uploads: HealthUpload[] = [];
  /** The session each of `uploads` came under. */
  const cookies: string[] = [];
  /** When each pass read the session, by the timers' clock rather than `world.now`. */
  const sessionReadsAt: number[] = [];
  let requests = 0;

  const world: World = {
    now: NOW,
    online: true,
    session: ada,
    refuse: () => false,
    sessionExpired: false,
  };

  await migrateLocalDatabase(db);

  const store = createHealthSyncStore(db);

  /** A fresh process: everything in memory is gone, and the database and Apple Health are as they were left. */
  function launch({ appVersion = '1.0.0' }: { appVersion?: string } = {}) {
    stopSync();
    health.quitApp();

    const sync = createHealthSync({
      source: createHealthSource(health.library),
      getHealthSyncStore: async () => store,
      getCookie: async () => {
        sessionReadsAt.push(Date.now());

        if (world.session === 'locked') {
          throw new Error('User interaction is not allowed.');
        }

        return world.session === null ? '' : `session=${world.session}`;
      },
      api: api ?? {
        whoIs: async (cookie) => {
          requests += 1;

          if (!world.online) {
            throw new Error('offline');
          }

          return UserId.parse(cookie.slice('session='.length));
        },
        upload: async (cookie, upload): Promise<UploadAnswer> => {
          requests += 1;

          if (!world.online) {
            throw new Error('offline');
          }

          if (world.sessionExpired) {
            return { kind: 'signed-out' };
          }

          const received = HealthUpload.parse(JSON.parse(JSON.stringify(upload)));

          if (world.refuse(received)) {
            return { kind: 'refused' };
          }

          uploads.push(received);
          cookies.push(cookie);

          return { kind: 'stored', status: { lastSyncedAt: world.now } };
        },
      },
      appVersion,
      ...triggers,
      now: () => world.now,
      pageSize,
    });

    stopSync = () => sync.stop();

    return sync;
  }

  return {
    db,
    world,
    health,
    uploads,
    cookies,
    sessionReadsAt,
    /** How often the phone has asked the server anything, answered or not. */
    requests: () => requests,
    launch,
    /** The ids uploaded so far, in order, whatever their type. */
    sentIds: () =>
      uploads.flatMap(({ sleep, resting_heart_rate, hrv }) =>
        [sleep, resting_heart_rate, hrv].flatMap(
          (read) => read?.samples.map(({ id }) => String(id)) ?? [],
        ),
      ),
    sentSteps: () => uploads.flatMap(({ steps }) => steps?.days ?? []),
  };
}

type Phone = Awaited<ReturnType<typeof phoneWithServer>>;

async function connected(phone: Phone) {
  const sync = phone.launch();

  await sync.connect(ada, () => true);
  await sync.settled();
  phone.uploads.length = 0;

  return sync;
}

afterEach(() => {
  stopSync();
  jest.restoreAllMocks();
});

describe('connecting Apple Health', () => {
  it('imports the last 90 days of every type, over as many uploads as it takes', async () => {
    const phone = await phoneWithServer({ pageSize: 2 });
    const { health } = phone;

    health.add(SLEEP, { start: NOW - 92 * DAY });

    const nights = [89, 60, 30, 2, 1].map((daysAgo) =>
      health.add(SLEEP, { start: NOW - daysAgo * DAY, value: 3 }),
    );

    const resting = health.add(RESTING, { start: NOW - DAY, value: 54 });
    const variability = health.add(HRV, { start: NOW - DAY, value: 61.5 });

    health.walk(NOW - 92 * DAY, 999);
    health.walk(NOW - 89 * DAY, 100);
    health.walk(NOW - HOUR, 200);
    health.walk(NOW - HOUR + 60_000, 40);

    const sync = phone.launch();

    await sync.connect(ada, () => true);
    await sync.settled();

    expect(phone.sentIds().sort()).toEqual([...nights, resting, variability].sort());
    expect(phone.sentSteps()).toEqual([
      { utcDay: '2026-09-30', hours: { '14': 100 } },
      { utcDay: '2026-12-28', hours: { '13': 240 } },
    ]);
    expect((await sync.connectionOf(ada))?.lastSyncedAt).toBe(NOW);
  });

  it('starts exactly 90 days back, and steps with the first whole UTC day after that', async () => {
    const phone = await phoneWithServer();
    const cutoff = Date.UTC(2026, 8, 29, 14, 30);
    const firstWholeDay = Date.UTC(2026, 8, 30);

    const atCutoff = ([SLEEP, RESTING, HRV] as const).map((type) => {
      phone.health.add(type, { start: cutoff - 1, value: 1 });

      return phone.health.add(type, { start: cutoff, value: 1 });
    });

    phone.health.walk(firstWholeDay - 1, 999);
    phone.health.walk(firstWholeDay, 10);

    const sync = phone.launch();

    await sync.connect(ada, () => true);
    await sync.settled();

    expect(phone.sentIds()).toEqual(atCutoff);
    expect(phone.sentSteps()).toEqual([{ utcDay: '2026-09-30', hours: { '0': 10 } }]);
  });

  it('sends heart rate in beats per minute and HRV in milliseconds, each with its own source', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);

    phone.health.add(RESTING, { start: NOW, value: 54, source: 'com.apple.health.WATCH' });
    phone.health.add(HRV, { start: NOW, value: 61.5, source: 'com.example.ring' });
    sync.kick();
    await sync.settled();

    expect(phone.uploads).toMatchObject([
      {
        resting_heart_rate: { samples: [{ value: 54, source: 'com.apple.health.WATCH' }] },
        hrv: { samples: [{ value: 61.5, source: 'com.example.ring' }] },
      },
    ]);
  });

  it('asks iOS to wake the app for sleep, steps, resting heart rate and HRV, and never for heart rate', async () => {
    const phone = await phoneWithServer();

    await connected(phone);

    expect([...phone.health.backgroundTypes()].sort()).toEqual([SLEEP, RESTING, HRV, STEPS].sort());
  });

  it('shows the permission sheet again when iOS has something to ask, and not once it is answered', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);

    phone.health.needsAsking();

    expect(await sync.checkAccess()).toBe('asked');
    expect(phone.health.phone.sheetShown).toBe(2);

    expect(await sync.checkAccess()).toBe('already-asked');
    expect(phone.health.phone.sheetShown).toBe(2);
  });

  it('watches for changes on the next try when iOS refuses the first', async () => {
    const phone = await phoneWithServer();
    const sync = phone.launch();

    jest.spyOn(console, 'error').mockImplementation(() => {});
    phone.health.phone.refusesObservers = true;
    await sync.connect(ada, () => true);
    await sync.settled();

    phone.health.phone.refusesObservers = false;
    await sync.checkAccess();
    await sync.settled();
    phone.uploads.length = 0;

    const variability = phone.health.add(HRV, { start: NOW, value: 60 });

    phone.health.announce(HRV);
    await sync.settled();

    expect(phone.sentIds()).toEqual([variability]);
  });
});

describe('a change in Apple Health', () => {
  it('is uploaded when it wakes an app that had been closed, without reading what was sent before', async () => {
    const phone = await phoneWithServer();

    phone.health.add(SLEEP, { start: NOW - 2 * DAY });
    await connected(phone);

    const woken = phone.launch();

    woken.kick();
    await woken.settled();
    phone.world.now = NOW + HOUR;

    const night = phone.health.add(SLEEP, { start: NOW });

    phone.health.announce(SLEEP);
    await woken.settled();

    expect(phone.sentIds()).toEqual([night]);
    expect(phone.uploads.at(-1)?.readAt).toBe(NOW + HOUR);
  });

  it('that arrives after a pass has read its type is sent by the pass after', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const { reached, release } = phone.health.holdNextSleepRead();

    sync.kick();
    await reached;

    const night = phone.health.add(SLEEP, { start: NOW });

    phone.health.announce(SLEEP);
    release();
    await sync.settled();

    expect(phone.uploads.map(({ sleep }) => sleep?.samples.map(({ id }) => id))).toEqual([
      [],
      [night],
    ]);
  });

  it('carries deletions by id', async () => {
    const phone = await phoneWithServer();
    const night = phone.health.add(SLEEP, { start: NOW - DAY });
    const sync = await connected(phone);

    phone.health.remove(SLEEP, night);
    sync.kick();
    await sync.settled();

    expect(phone.uploads[0]?.sleep).toEqual({ samples: [], deleted: [night] });
  });
});

describe('a page of changes', () => {
  it('that is all deletions is followed by the next one in the same wake', async () => {
    const phone = await phoneWithServer({ pageSize: 2 });
    const first = phone.health.add(SLEEP, { start: NOW - DAY });
    const second = phone.health.add(SLEEP, { start: NOW - DAY });
    const sync = await connected(phone);

    phone.health.remove(SLEEP, first);
    phone.health.remove(SLEEP, second);

    const night = phone.health.add(SLEEP, { start: NOW });

    sync.kick();
    await sync.settled();

    expect(phone.sentIds()).toEqual([night]);
  });
});

describe('a wake while the phone is locked', () => {
  it('uploads nothing, and the next unlocked wake for any one type catches up on all four', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);

    const missed = [
      phone.health.add(SLEEP, { start: NOW }),
      phone.health.add(RESTING, { start: NOW, value: 55 }),
      phone.health.add(HRV, { start: NOW, value: 60 }),
    ];

    phone.health.walk(NOW, 300);
    phone.health.phone.locked = true;
    phone.health.announce(SLEEP);
    await sync.settled();

    const whileLocked = phone.uploads.length;

    phone.health.phone.locked = false;
    phone.health.announce(STEPS);
    await sync.settled();

    expect(whileLocked).toBe(0);
    expect(phone.sentIds()).toEqual(missed);
    expect(phone.sentSteps()).toEqual([{ utcDay: '2026-12-28', hours: { '14': 300 } }]);
  });

  it('that lets some types be read sends those, leaves the rest out, and reads the rest next time', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const night = phone.health.add(SLEEP, { start: NOW });
    const variability = phone.health.add(HRV, { start: NOW, value: 60 });

    phone.health.phone.unreadable.add(SLEEP);
    sync.kick();
    await sync.settled();

    const [first] = phone.uploads;

    phone.health.phone.unreadable.clear();
    sync.kick();
    await sync.settled();

    expect(first).not.toHaveProperty('sleep');
    expect(phone.sentIds()).toEqual([variability, night]);
  });
});

describe('an upload that cannot be sent', () => {
  it('keeps the time it was read and goes up after a restart', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const night = phone.health.add(SLEEP, { start: NOW });

    phone.world.online = false;
    phone.world.now = NOW + HOUR;
    sync.kick();
    await sync.settled();

    phone.world.online = true;
    phone.world.now = NOW + 5 * HOUR;

    const relaunched = phone.launch();

    relaunched.kick();
    await relaunched.settled();

    expect(phone.uploads[0]).toMatchObject({
      readAt: NOW + HOUR,
      sleep: { samples: [{ id: night }] },
    });
  });

  it('because the Keychain is locked still waits, with the time it was read', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const night = phone.health.add(SLEEP, { start: NOW });

    phone.world.session = 'locked';
    sync.kick();
    await sync.settled();

    const whileLocked = phone.uploads.length;

    phone.world.session = ada;
    phone.world.now = NOW + HOUR;
    sync.kick();
    await sync.settled();

    expect(whileLocked).toBe(0);
    expect(phone.uploads[0]).toMatchObject({ readAt: NOW, sleep: { samples: [{ id: night }] } });
  });

  it('because the phone could not store it is read again after a restart', async () => {
    const phone = await phoneWithServer();
    const deleted = phone.health.walk(NOW - DAY, 80);
    const sync = await connected(phone);
    const night = phone.health.add(SLEEP, { start: NOW });

    phone.health.walk(NOW, 300);
    phone.health.forgetWalk(deleted);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await phone.db.execAsync(
      "CREATE TRIGGER disk_full BEFORE INSERT ON health_uploads BEGIN SELECT RAISE(ABORT, 'disk full'); END",
    );
    sync.kick();
    await sync.settled();
    await phone.db.execAsync('DROP TRIGGER disk_full');

    const relaunched = phone.launch();

    relaunched.kick();
    await relaunched.settled();

    expect(phone.sentIds()).toEqual([night]);
    expect(phone.sentSteps()).toEqual([
      { utcDay: '2026-12-28', hours: { '14': 300 } },
      { utcDay: '2026-12-27', hours: {} },
    ]);
  });

  it('because what was stored is unreadable is set aside, and the ones after it still go', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const complaints = jest.spyOn(console, 'error').mockImplementation(() => {});

    phone.world.online = false;
    phone.health.add(SLEEP, { start: NOW });
    sync.kick();
    await sync.settled();
    await phone.db.runAsync('UPDATE health_uploads SET body = \'{"readAt":"secret"}\'');

    const unreadable = await phone.db.getAllAsync('SELECT id, body FROM health_uploads');

    const later = phone.health.add(SLEEP, { start: NOW });

    phone.world.online = true;

    const relaunched = phone.launch();

    relaunched.kick();
    await relaunched.settled();

    expect(phone.sentIds()).toEqual([later]);
    expect(unreadable).toHaveLength(1);
    expect(
      await phone.db.getAllAsync(
        "SELECT id, body FROM health_uploads WHERE refused_app_version = '1.0.0'",
      ),
    ).toEqual(unreadable);
    expect(complaints.mock.calls).toEqual([[expect.stringContaining('could not be read')]]);
    expect(JSON.stringify(complaints.mock.calls)).not.toContain('secret');
  });

  it('because the answer never finishes is given up on, and goes with the next wake', async () => {
    jest.useFakeTimers();

    try {
      const received: { readAt: number }[] = [];
      let stall = false;

      const phone = await phoneWithServer({
        api: createHealthApi({
          baseUrl: 'http://localhost:3000',
          timeoutMs: 10_000,
          fetch: async (input, init) => {
            const request = new Request(input, init);

            if (request.url.endsWith('/me')) {
              return Response.json(Me.parse({ id: ada, name: 'Ada', email: 'ada@example.com' }));
            }

            const answer = Response.json({ lastSyncedAt: NOW });

            if (stall) {
              // The headers have arrived and the body never does, until the request is given up on.
              answer.text = () =>
                new Promise((_, reject) => {
                  init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
                });
            } else {
              received.push(HealthUpload.parse(JSON.parse(await request.text())));
            }

            return answer;
          },
        }),
      });

      const sync = await connected(phone);

      received.length = 0;
      stall = true;
      sync.kick();

      const stalled = sync.settled();

      await jest.advanceTimersByTimeAsync(10_000);
      await stalled;

      stall = false;
      phone.world.now = NOW + HOUR;
      phone.health.add(SLEEP, { start: NOW });
      sync.kick();
      await sync.settled();

      expect(received.map(({ readAt }) => readAt)).toEqual([NOW, NOW + HOUR]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not pile up reads that found nothing', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);

    phone.world.online = false;

    for (let hour = 1; hour <= 3; hour += 1) {
      phone.world.now = NOW + hour * HOUR;
      sync.kick();
      await sync.settled();
    }

    phone.world.online = true;
    phone.world.now = NOW + 4 * HOUR;
    sync.kick();
    await sync.settled();

    expect(phone.uploads.map(({ readAt }) => readAt)).toEqual([NOW + 4 * HOUR]);
  });

  it('because the server refuses it does not hold up later ones, and is tried again by a new version of the app', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const refused = phone.health.add(SLEEP, { start: NOW });

    phone.world.refuse = ({ sleep }) => sleep?.samples.some(({ id }) => id === refused) ?? false;
    sync.kick();
    await sync.settled();

    const later = phone.health.add(SLEEP, { start: NOW });

    sync.kick();
    await sync.settled();

    const sameVersion = phone.sentIds();

    phone.world.refuse = () => false;

    const updated = phone.launch({ appVersion: '1.1.0' });

    updated.kick();
    await updated.settled();

    expect(sameVersion).toEqual([later]);
    expect(phone.sentIds()).toEqual([later, refused]);
  });
});

describe('an upload that failed while the app stays open', () => {
  beforeEach(() => jest.useFakeTimers());

  afterEach(() => jest.useRealTimers());

  it.each(['/me', '/me/health/uploads'])(
    'goes by itself once the server recovers from answering %s with a 503, and is not tried again after',
    async (failingPath) => {
      const start = Date.now();
      const failedAt: number[] = [];
      const received: HealthUpload[] = [];
      let requests = 0;
      let down = true;

      const phone = await phoneWithServer({
        api: createHealthApi({
          baseUrl: 'http://localhost:3000',
          timeoutMs: 10_000,
          fetch: async (input, init) => {
            const request = new Request(input, init);
            const { pathname } = new URL(request.url);

            requests += 1;

            if (down && pathname === failingPath) {
              failedAt.push(Date.now() - start);

              return new Response('', { status: 503 });
            }

            if (pathname === '/me') {
              return Response.json(Me.parse({ id: ada, name: 'Ada', email: 'ada@example.com' }));
            }

            received.push(HealthUpload.parse(JSON.parse(await request.text())));

            return Response.json({ lastSyncedAt: NOW });
          },
        }),
      });

      const night = phone.health.add(SLEEP, { start: NOW - DAY });
      const sync = phone.launch();

      await sync.connect(ada, () => true);
      await jest.advanceTimersByTimeAsync(6_000);
      down = false;
      await jest.advanceTimersByTimeAsync(14_000);
      await sync.settled();

      const untilRecovered = requests;

      await jest.advanceTimersByTimeAsync(HOUR);

      expect(failedAt).toEqual([0, 5_000]);
      expect(received.flatMap(({ sleep }) => sleep?.samples.map(({ id }) => id) ?? [])).toEqual([
        night,
      ]);
      expect(requests).toBe(untilRecovered);
    },
  );

  it.each([
    ['someone else signs in', grace],
    ['the person signs out', null],
  ])('is not sent by its retry when %s first, and waits for its own person', async (_who, next) => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const night = phone.health.add(SLEEP, { start: NOW });

    const start = Date.now();

    phone.cookies.length = 0;
    phone.sessionReadsAt.length = 0;
    phone.world.online = false;
    sync.kick();
    await sync.settled();

    phone.world.session = next;
    phone.world.online = true;
    await jest.advanceTimersByTimeAsync(HOUR);

    const readsMeanwhile = phone.sessionReadsAt.map((at) => at - start);
    const sentMeanwhile = phone.uploads.length;

    phone.world.session = ada;
    sync.kick();
    await sync.settled();

    expect(readsMeanwhile).toEqual([0, 5_000]);
    expect(sentMeanwhile).toBe(0);
    expect(phone.sentIds()).toEqual([night]);
    expect(new Set(phone.cookies)).toEqual(new Set([`session=${ada}`]));
  });

  it.each<[string, Partial<World>]>([
    ['the phone is locked', { session: 'locked' }],
    ['the session has expired', { sessionExpired: true }],
  ])('because %s waits for the next wake instead of a retry', async (_why, trouble) => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const night = phone.health.add(SLEEP, { start: NOW });

    Object.assign(phone.world, trouble);
    sync.kick();
    await sync.settled();
    Object.assign(phone.world, { session: ada, sessionExpired: false });
    await jest.advanceTimersByTimeAsync(HOUR);

    const withoutWake = phone.uploads.length;

    sync.kick();
    await sync.settled();

    expect(withoutWake).toBe(0);
    expect(phone.sentIds()).toEqual([night]);
  });

  it.each<[string, (phone: Phone, foreground: () => void) => void]>([
    ['the app comes to the front', (_phone, foreground) => foreground()],
    ['Apple Health changes', (phone) => phone.health.announce(SLEEP)],
  ])(
    'asks the server nothing when %s while the phone is known to be offline, and goes once it reconnects',
    async (_event, happen) => {
      let network = (_state: NetworkState) => {};
      let appState = (_state: AppStateStatus) => {};
      const before = AppState.currentState;

      AppState.currentState = 'active';
      jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
        appState = listener;

        return { remove: () => {} };
      });

      try {
        const phone = await phoneWithServer({
          triggers: watchPhone((listener) => {
            network = listener;

            return { remove: () => {} };
          }),
        });

        const sync = await connected(phone);
        const failed = phone.health.add(SLEEP, { start: NOW });

        phone.world.online = false;
        sync.kick();
        await sync.settled();
        network({ isConnected: false });

        const askedBefore = phone.requests();
        const readOffline = phone.health.add(SLEEP, { start: NOW });

        phone.world.now = NOW + HOUR;
        happen(phone, () => appState('active'));
        await sync.settled();
        await jest.advanceTimersByTimeAsync(HOUR);

        const askedOffline = phone.requests() - askedBefore;

        phone.world.online = true;
        phone.world.now = NOW + 2 * HOUR;
        network({ isConnected: true });
        await sync.settled();

        expect(askedOffline).toBe(0);
        expect(phone.sentIds()).toEqual([failed, readOffline]);
        expect(
          phone.uploads.find(({ sleep }) => sleep?.samples.some(({ id }) => id === readOffline))
            ?.readAt,
        ).toBe(NOW + HOUR);
      } finally {
        AppState.currentState = before;
      }
    },
  );

  it('because the phone went offline between two uploads is not tried until it reconnects, and then goes once', async () => {
    let network = (_state: NetworkState) => {};

    const phone = await phoneWithServer({
      pageSize: 1,
      triggers: watchPhone((listener) => {
        network = listener;

        return { remove: () => {} };
      }),
    });

    const sync = await connected(phone);
    const first = phone.health.add(SLEEP, { start: NOW - DAY });
    const second = phone.health.add(SLEEP, { start: NOW });

    const unsubscribe = sync.subscribe(() => {
      unsubscribe();
      network({ isConnected: false });
    });

    const askedBefore = phone.requests();

    sync.kick();
    await sync.settled();
    await jest.advanceTimersByTimeAsync(HOUR);

    const askedByDisconnect = phone.requests() - askedBefore;
    const sentByDisconnect = phone.sentIds();

    network({ isConnected: true });
    await sync.settled();
    await jest.advanceTimersByTimeAsync(HOUR);

    expect(askedByDisconnect).toBe(1);
    expect(sentByDisconnect).toEqual([first]);
    expect(phone.sentIds()).toEqual([first, second]);
  });

  it('because the phone could not store it is read again by the retry', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const night = phone.health.add(SLEEP, { start: NOW });

    jest.spyOn(console, 'error').mockImplementation(() => {});
    await phone.db.execAsync(
      "CREATE TRIGGER disk_full BEFORE INSERT ON health_uploads BEGIN SELECT RAISE(ABORT, 'disk full'); END",
    );
    sync.kick();
    await sync.settled();
    await phone.db.execAsync('DROP TRIGGER disk_full');
    await jest.advanceTimersByTimeAsync(5_000);

    expect(phone.sentIds()).toEqual([night]);
  });
});

it('stopping stops watching Apple Health', async () => {
  const phone = await phoneWithServer();
  const sync = await connected(phone);
  const watched = phone.health.watchedTypes();

  sync.stop();

  expect(watched).toHaveLength(4);
  expect(phone.health.watchedTypes()).toEqual([]);
});

describe('whose data it is', () => {
  it("never uploads one person's data under another's session", async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);

    phone.health.add(SLEEP, { start: NOW });
    phone.world.session = grace;
    sync.kick();
    await sync.settled();

    expect(phone.uploads).toEqual([]);
    expect(await sync.connectionOf(grace)).toBeNull();
  });

  it('reads nothing while signed out, and catches up after signing in', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const night = phone.health.add(SLEEP, { start: NOW });

    phone.world.session = null;
    sync.kick();
    await sync.settled();
    phone.world.session = ada;
    phone.world.now = NOW + HOUR;
    sync.kick();
    await sync.settled();

    expect(phone.uploads.map(({ readAt }) => readAt)).toEqual([NOW + HOUR]);
    expect(phone.sentIds()).toEqual([night]);
  });

  it('sends each person only what was read for them, however they take turns on one phone', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);

    phone.world.online = false;
    phone.world.now = NOW + HOUR;

    const night = phone.health.add(SLEEP, { start: NOW });

    sync.kick();
    await sync.settled();

    phone.world.online = true;
    phone.world.session = grace;
    phone.world.now = NOW + 2 * HOUR;
    await sync.connect(grace, () => true);
    await sync.settled();

    phone.world.session = ada;
    phone.world.now = NOW + 3 * HOUR;
    await sync.connect(ada, () => true);
    await sync.settled();

    const nights = phone.uploads.flatMap(
      ({ readAt, sleep }, index) =>
        sleep?.samples.map(({ id }) => ({
          id,
          readAt,
          cookie: phone.cookies.at(index - phone.uploads.length),
        })) ?? [],
    );

    expect(nights).toEqual([
      { id: night, readAt: NOW + 2 * HOUR, cookie: `session=${grace}` },
      { id: night, readAt: NOW + HOUR, cookie: `session=${ada}` },
    ]);
    expect(await sync.syncsToSomeoneElse(grace)).toBe(true);
  });

  it('leaves the phone with whoever it synced to when the account changes before connecting ends', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);

    await expect(sync.connect(grace, () => false)).rejects.toThrow('account changed');

    expect((await sync.connectionOf(ada))?.userId).toBe(ada);
  });
});

describe('steps', () => {
  it('are sent again only for days that changed, each as a whole day', async () => {
    const phone = await phoneWithServer();

    phone.health.walk(NOW - DAY, 100);
    phone.health.walk(NOW - 5 * HOUR, 50);

    const sync = await connected(phone);

    phone.health.walk(NOW, 70);
    sync.kick();
    await sync.settled();

    expect(phone.sentSteps()).toEqual([{ utcDay: '2026-12-28', hours: { '9': 50, '14': 70 } }]);
  });

  it('walked across midnight UTC stay in hour 0 when only the new day is read again', async () => {
    const phone = await phoneWithServer();
    const midnight = Date.UTC(2026, 11, 28);

    phone.health.walk(midnight - 5 * 60_000, 100, midnight + 5 * 60_000);

    const sync = await connected(phone);

    phone.health.walk(NOW, 70);
    sync.kick();
    await sync.settled();

    expect(phone.sentSteps()).toEqual([{ utcDay: '2026-12-28', hours: { '0': 50, '14': 70 } }]);
  });

  it('walked into the first day imported are sent, and cleared when that walk is deleted', async () => {
    const phone = await phoneWithServer();
    const firstWholeDay = Date.UTC(2026, 8, 30);

    const crossing = phone.health.walk(firstWholeDay - 5 * 60_000, 100, firstWholeDay + 5 * 60_000);

    const sync = phone.launch();

    await sync.connect(ada, () => true);
    await sync.settled();

    const imported = phone.sentSteps();

    phone.health.forgetWalk(crossing);
    sync.kick();
    await sync.settled();

    expect(imported).toEqual([{ utcDay: '2026-09-30', hours: { '0': 50 } }]);
    expect(phone.sentSteps().slice(1)).toEqual([{ utcDay: '2026-09-30', hours: {} }]);
  });

  it('walked into the first day imported leave its total when deleted, and the rest of the day stays', async () => {
    const phone = await phoneWithServer();
    const firstWholeDay = Date.UTC(2026, 8, 30);

    const crossing = phone.health.walk(firstWholeDay - 5 * 60_000, 100, firstWholeDay + 5 * 60_000);

    phone.health.walk(firstWholeDay + 10 * 60_000, 30);

    const sync = phone.launch();

    await sync.connect(ada, () => true);
    await sync.settled();

    const imported = phone.sentSteps();

    phone.health.forgetWalk(crossing);
    sync.kick();
    await sync.settled();

    expect(imported).toEqual([{ utcDay: '2026-09-30', hours: { '0': 80 } }]);
    expect(phone.sentSteps().slice(1)).toEqual([{ utcDay: '2026-09-30', hours: { '0': 30 } }]);
  });

  it('that were all deleted from a day clear it, even the only day there is', async () => {
    const phone = await phoneWithServer();

    const deleted = phone.health.walk(NOW - DAY, 80);
    const sync = await connected(phone);

    phone.health.forgetWalk(deleted);
    sync.kick();
    await sync.settled();
    sync.kick();
    await sync.settled();

    expect(phone.sentSteps()).toEqual([{ utcDay: '2026-12-27', hours: {} }]);
  });

  it('on the first days, once hidden, are never cleared, even when some there and elsewhere were deleted', async () => {
    const phone = await phoneWithServer();

    phone.health.walk(NOW - 4 * DAY, 100);
    phone.health.walk(NOW - 3 * DAY, 60);

    const deletedOnHiddenDay = phone.health.walk(NOW - 3 * DAY, 40);
    const deletedOnSharedDay = phone.health.walk(NOW - DAY, 30);

    phone.health.walk(NOW - DAY, 20);

    const sync = await connected(phone);

    phone.health.shareStepsFrom(NOW - 2 * DAY);
    phone.health.forgetWalk(deletedOnHiddenDay);
    phone.health.forgetWalk(deletedOnSharedDay);
    sync.kick();
    await sync.settled();

    expect(phone.sentSteps()).toEqual([{ utcDay: '2026-12-27', hours: { '14': 20 } }]);
  });

  it('from every page of a long import are sent at once, and still clear their day when deleted', async () => {
    // Steps are read 520 to a page and remembered 500 to a write, so the first page takes two writes.
    const phone = await phoneWithServer({ pageSize: 65 });

    for (let walk = 0; walk < 505; walk += 1) {
      phone.health.walk(NOW - 3 * DAY, 1);
    }

    const inSecondWrite = phone.health.walk(NOW - 2 * DAY, 40);

    for (let walk = 0; walk < 95; walk += 1) {
      phone.health.walk(NOW - 3 * DAY, 1);
    }

    const onSecondPage = phone.health.walk(NOW - DAY, 80);
    const sync = phone.launch();

    await sync.connect(ada, () => true);
    await sync.settled();

    const imported = phone.sentSteps();

    phone.health.forgetWalk(inSecondWrite);
    phone.health.forgetWalk(onSecondPage);
    sync.kick();
    await sync.settled();

    expect(imported).toEqual([
      { utcDay: '2026-12-25', hours: { '14': 600 } },
      { utcDay: '2026-12-26', hours: { '14': 40 } },
      { utcDay: '2026-12-27', hours: { '14': 80 } },
    ]);
    expect(phone.sentSteps().slice(3)).toEqual([
      { utcDay: '2026-12-26', hours: {} },
      { utcDay: '2026-12-27', hours: {} },
    ]);
  });

  it('more than 90 days old are forgotten by the phone, but not before they are uploaded', async () => {
    const phone = await phoneWithServer();
    const sync = phone.launch();

    phone.health.walk(NOW - 80 * DAY, 100);
    phone.health.walk(NOW - 79 * DAY, 50);
    phone.world.online = false;
    await sync.connect(ada, () => true);
    await sync.settled();
    phone.world.now = NOW + 11 * DAY;
    sync.kick();
    await sync.settled();

    const kept = await phone.db.getAllAsync('SELECT utc_day FROM health_step_days');

    phone.world.online = true;
    sync.kick();
    await sync.settled();

    expect(kept).toMatchObject([{ utc_day: '2026-10-10' }]);
    expect(phone.sentSteps()).toEqual([
      { utcDay: '2026-10-09', hours: { '14': 100 } },
      { utcDay: '2026-10-10', hours: { '14': 50 } },
    ]);
  });

  it('are corrected on days that have since become older than 90 days', async () => {
    const phone = await phoneWithServer();
    const removed = phone.health.walk(NOW - 80 * DAY, 100);
    const sync = await connected(phone);

    phone.world.now = NOW + 40 * DAY;
    phone.health.walk(NOW - 79 * DAY, 50);
    sync.kick();
    await sync.settled();
    phone.health.forgetWalk(removed);
    sync.kick();
    await sync.settled();

    expect(phone.sentSteps()).toEqual([
      { utcDay: '2026-10-10', hours: { '14': 50 } },
      { utcDay: '2026-10-09', hours: {} },
    ]);
  });

  it('with an impossible count hold up nothing else, and are sent once corrected', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const night = phone.health.add(SLEEP, { start: NOW });

    phone.health.walk(NOW - DAY, 200);

    const impossible = phone.health.walk(NOW, 1_000_001);

    sync.kick();
    await sync.settled();

    const first = phone.sentSteps();

    phone.health.forgetWalk(impossible);
    phone.health.walk(NOW, 300);

    const variability = phone.health.add(HRV, { start: NOW, value: 60 });

    sync.kick();
    await sync.settled();

    expect(first).toEqual([{ utcDay: '2026-12-27', hours: { '14': 200 } }]);
    expect(phone.sentIds()).toEqual([night, variability]);
    expect(phone.sentSteps().slice(1)).toEqual([{ utcDay: '2026-12-28', hours: { '14': 300 } }]);
  });

  it('over more than 100 changed days go up in whole days over several uploads', async () => {
    const phone = await phoneWithServer();
    const sync = await connected(phone);
    const days = 130;

    phone.world.now = NOW + 60 * DAY;

    for (let day = 0; day < days; day += 1) {
      phone.health.walk(NOW - 80 * DAY + day * DAY, day + 1);
    }

    sync.kick();
    await sync.settled();
    sync.kick();
    await sync.settled();

    expect(phone.uploads.map(({ steps }) => steps?.days.length)).toEqual([100, 30, 0]);
    expect(new Set(phone.sentSteps().map(({ utcDay }) => utcDay)).size).toBe(days);
  });

  it('are left alone when the phone stops sharing them, which looks like deleting them all', async () => {
    const phone = await phoneWithServer();

    phone.health.walk(NOW - DAY, 100);

    const sync = await connected(phone);

    phone.health.turnOffSteps();
    sync.kick();
    await sync.settled();

    const afterTurningOff = phone.sentSteps();

    // Another day gains steps, so the days around it are compared again.
    phone.health.walk(NOW - 2 * DAY, 20);
    sync.kick();
    await sync.settled();

    expect(afterTurningOff).toEqual([]);
    expect(phone.sentSteps()).toEqual([{ utcDay: '2026-12-26', hours: { '14': 20 } }]);
  });
});
