import {
  HEALTH_SAMPLE_TYPES,
  HEALTH_UPLOAD_MAX_STEP_DAYS,
  utcDayOf,
  type HealthSampleId,
  type HealthSampleType,
  type HealthUpload,
  type StepDay,
  type UserId,
  type UtcDay,
} from '@compound/contracts';

import { createSyncScheduler, type PassResult, type SyncTriggers } from '../sync/syncScheduler.ts';
import type { HealthApi } from './healthApi.ts';
import { DAY_MS, type HealthSource, type StepSampleDays } from './healthSource.ts';
import { firstStepDay, type Connection, type HealthSyncStore } from './healthSyncStore.ts';

const PAGE_SIZE = 250;

/** Only the dates of step samples are read, never the samples themselves, so a page can be larger. */
const STEP_PAGE_FACTOR = 8;

export type HealthSyncOptions = {
  /** Null without HealthKit, where nothing syncs. */
  source: HealthSource | null;
  getHealthSyncStore: () => Promise<HealthSyncStore>;
  api: Pick<HealthApi, 'whoIs' | 'upload'>;
  /** Empty when signed out. Rejects while the phone is locked, because the Keychain is locked too. */
  getCookie: () => Promise<string>;
  appVersion: string;
  /** Whether the phone is known to be offline. Reconnecting must be one of the wake-ups. */
  isOffline: () => boolean;
  now?: () => number;
  pageSize?: number;
} & SyncTriggers;

function daysCovered({ firstDay, lastDay }: Pick<StepSampleDays, 'firstDay' | 'lastDay'>) {
  const days: UtcDay[] = [];

  for (let start = Date.parse(firstDay); start <= Date.parse(lastDay); start += DAY_MS) {
    days.push(utcDayOf(start));
  }

  return days;
}

/**
 * Copies Apple Health to the server for the person who connected it. Each pass reads everything new in every type,
 * whatever woke it, because Apple never repeats a change it announced while the phone was locked. What was read waits in
 * the local database until the server has it.
 */
export function createHealthSync({
  source,
  getHealthSyncStore,
  api,
  getCookie,
  appVersion,
  now = Date.now,
  pageSize = PAGE_SIZE,
  wakeUps,
  canRetry,
  isOffline,
}: HealthSyncOptions) {
  const listeners = new Set<() => void>();
  let stopped = false;
  let stopObserving: (() => void) | null = null;
  let verifiedSession: { cookie: string; userId: UserId | null } | null = null;

  /**
   * The days of steps to send, each whole: those a new or deleted sample covers, if their steps differ from what was last
   * queued. `readUpTo` is saved once they are queued, and is null when a day couldn't be used, so the same changes are
   * looked at again next time.
   */
  async function readSteps(
    healthSource: HealthSource,
    store: HealthSyncStore,
    { userId, importFrom }: Connection,
  ) {
    const covered: Pick<StepSampleDays, 'firstDay' | 'lastDay'>[] = [];
    const deleted: HealthSampleId[] = [];
    let anchor = await store.anchor(userId, 'steps');
    let more: boolean;

    do {
      const page = await healthSource.readStepChanges({
        anchor,
        from: firstStepDay(importFrom),
        limit: pageSize * STEP_PAGE_FACTOR,
      });

      await store.rememberStepSamples(userId, page.added);
      covered.push(...page.added);
      deleted.push(...page.deleted);
      ({ anchor, more } = page);
    } while (more);

    covered.push(...(await store.daysOfStepSamples(userId, deleted)));

    const touched = [...new Set(covered.flatMap(daysCovered))].sort();
    const [earliest] = touched;

    if (earliest === undefined) {
      return { days: [], readUpTo: { anchor, deleted } };
    }

    const { days, unreadable } = await healthSource.readSteps(Date.parse(earliest));
    const sent = await store.sentStepDays(userId, earliest);
    const readable = new Set([...days.map(({ utcDay }) => utcDay), ...unreadable]);

    // A day can also go missing because the person stopped sharing it. Then some of its samples were never deleted.
    const emptied = await store.daysLeftEmpty(
      userId,
      touched.filter((day) => !readable.has(day)),
      deleted,
    );

    const changed = [
      ...days.filter(({ utcDay }) => touched.includes(utcDay)),
      ...emptied.map((utcDay): StepDay => ({ utcDay, hours: {} })),
    ].filter(({ utcDay, hours }) => sent.get(utcDay) !== JSON.stringify(hours));

    return { days: changed, readUpTo: unreadable.length > 0 ? null : { anchor, deleted } };
  }

  /** One page of each type still being read. A type that can't be read is left out and keeps its place for next time. */
  async function readPage(
    healthSource: HealthSource,
    store: HealthSyncStore,
    { userId, importFrom }: Connection,
    types: readonly HealthSampleType[],
  ) {
    async function read<Page>(
      type: HealthSampleType,
      page: (request: { anchor: string | null; from: number; limit: number }) => Promise<Page>,
    ) {
      return types.includes(type)
        ? readable(async () =>
            page({ anchor: await store.anchor(userId, type), from: importFrom, limit: pageSize }),
          )
        : null;
    }

    const [sleep, restingHeartRate, hrv] = await Promise.all([
      read('sleep', (request) => healthSource.readSleep(request)),
      read('resting_heart_rate', (request) =>
        healthSource.readMeasured('resting_heart_rate', request),
      ),
      read('hrv', (request) => healthSource.readMeasured('hrv', request)),
    ]);

    return { sleep, resting_heart_rate: restingHeartRate, hrv };
  }

  /**
   * Queues each page before moving its anchor on, so a crash in between reads the page again, and the server ignores what
   * it already has.
   */
  async function readEverything(
    healthSource: HealthSource,
    store: HealthSyncStore,
    connection: Connection,
  ) {
    const { userId } = connection;
    let types: readonly HealthSampleType[] = HEALTH_SAMPLE_TYPES;

    const [firstPages, steps] = await Promise.all([
      readPage(healthSource, store, connection, types),
      readable(() => readSteps(healthSource, store, connection)),
    ]);

    let pages = firstPages;
    let days = steps?.days ?? null;
    const stepsReadUpTo = steps?.readUpTo ?? null;

    while (days !== null || Object.values(pages).some((page) => page !== null)) {
      const upload: HealthUpload = { readAt: now() };

      if (pages.sleep !== null) {
        upload.sleep = pages.sleep.read;
      }

      if (pages.resting_heart_rate !== null) {
        upload.resting_heart_rate = pages.resting_heart_rate.read;
      }

      if (pages.hrv !== null) {
        upload.hrv = pages.hrv.read;
      }

      if (days !== null) {
        upload.steps = { days: days.slice(0, HEALTH_UPLOAD_MAX_STEP_DAYS) };
      }

      await store.queue(userId, upload);
      await store.setStepDays(userId, upload.steps?.days ?? []);

      for (const type of types) {
        const page = pages[type];

        if (page !== null) {
          await store.setAnchor(userId, type, page.anchor);
        }
      }

      const daysLeft: StepDay[] = days?.slice(HEALTH_UPLOAD_MAX_STEP_DAYS) ?? [];

      if (days !== null && daysLeft.length === 0 && stepsReadUpTo !== null) {
        await store.forgetStepSamples(userId, stepsReadUpTo.deleted);
        await store.setAnchor(userId, 'steps', stepsReadUpTo.anchor);
        await store.pruneStepDays(userId, now());
      }

      days = daysLeft.length > 0 ? daysLeft : null;
      types = types.filter((type) => pages[type]?.more === true);
      pages = await readPage(healthSource, store, connection, types);
    }
  }

  /**
   * Sends what is waiting, oldest first, but only with a session that belongs to the person it was read for. Throws when
   * the server can't be reached, and leaves the rest queued.
   */
  async function uploadAll(
    store: HealthSyncStore,
    userId: UserId,
    cookie: string,
  ): Promise<PassResult> {
    if (verifiedSession?.cookie !== cookie) {
      verifiedSession = { cookie, userId: await api.whoIs(cookie) };
    }

    if (verifiedSession.userId !== userId) {
      return 'waiting';
    }

    for (;;) {
      const next = await store.nextUpload(userId, appVersion);

      if (next === null) {
        return 'done';
      }

      if (next.body === null) {
        console.error('A queued health upload could not be read, so it was set aside');
        await store.refused(userId, next.id, appVersion);
        continue;
      }

      if (isOffline()) {
        return 'waiting';
      }

      const answer = await api.upload(cookie, next.body);

      switch (answer.kind) {
        case 'stored':
          await store.uploaded(userId, next.id, answer.status.lastSyncedAt);
          notify();
          break;
        case 'refused':
          await store.refused(userId, next.id, appVersion);
          break;
        case 'signed-out':
          return 'waiting';
        default: {
          const _exhaustive: never = answer;

          return _exhaustive;
        }
      }
    }
  }

  async function syncOnce(healthSource: HealthSource): Promise<PassResult> {
    const store = await getHealthSyncStore();
    const connection = await store.connection();

    if (connection === null) {
      return 'done';
    }

    await observe(healthSource);

    const cookie = await readable(getCookie);

    const someoneElse =
      verifiedSession !== null &&
      verifiedSession.cookie === cookie &&
      verifiedSession.userId !== connection.userId;

    if (cookie === '' || someoneElse) {
      return 'waiting';
    }

    await readEverything(healthSource, store, connection);

    return cookie === null || isOffline()
      ? 'waiting'
      : uploadAll(store, connection.userId, cookie).catch((): PassResult => 'failed');
  }

  /** Every pass tries until it works once, so a failure at launch or on connecting doesn't last until the next launch. */
  async function observe(healthSource: HealthSource) {
    if (stopObserving !== null) {
      return;
    }

    try {
      stopObserving = await healthSource.observe(kick);

      if (stopped) {
        stopObserving();
      }
    } catch (error) {
      console.error("Apple Health changes can't be watched yet; the next sync tries again", error);
    }
  }

  const scheduler =
    source === null
      ? null
      : createSyncScheduler({
          pass: () =>
            syncOnce(source).catch((error): PassResult => {
              console.error('Health sync stopped early', error);

              return 'failed';
            }),
          wakeUps,
          canRetry,
        });

  /** Reads and uploads now. During a pass, runs one more after it, since the change may have come too late for that one. */
  function kick() {
    scheduler?.kick();
  }

  function appleHealth() {
    if (source === null) {
      throw new Error('This device has no Apple Health');
    }

    return source;
  }

  function notify() {
    for (const listener of listeners) {
      listener();
    }
  }

  return {
    available: source !== null,
    kick,
    /** Resolves when the pass running now (if any) has finished. */
    settled: async () => scheduler?.settled(),

    /** Ends the retries and wake-ups. A pass running now still finishes. */
    stop() {
      stopped = true;
      stopObserving?.();
      scheduler?.stop();
    },

    /** Asks iOS for access again, for someone already connected. `already-asked` means only the Health app can change it. */
    async checkAccess() {
      const access = await appleHealth().requestAccess();

      kick();

      return access;
    },

    /**
     * Makes this phone sync to this person, instead of whoever it synced to before. Only call it once they have agreed to
     * that: iOS gives access to the app, not the person, so it may have nothing left to ask. `stillSignedIn` is checked
     * last, in case the account changed while Apple's sheet was up.
     */
    async connect(userId: UserId, stillSignedIn: () => boolean) {
      await appleHealth().requestAccess();

      if (!stillSignedIn()) {
        throw new Error('The account changed before Apple Health was connected');
      }

      await (await getHealthSyncStore()).connect(userId, now());
      kick();
      notify();
    },

    /** Whether this phone syncs to someone other than this person. */
    async syncsToSomeoneElse(userId: UserId) {
      const connection = await (await getHealthSyncStore()).connection();

      return connection !== null && connection.userId !== userId;
    },

    /** This person's connection on this phone, or null when they haven't connected it or someone else has since. */
    async connectionOf(userId: UserId): Promise<Connection | null> {
      const connection = await (await getHealthSyncStore()).connection();

      return connection?.userId === userId ? connection : null;
    },

    /** Calls back whenever a connection or its last sync time changes. Returns its unsubscribe. */
    subscribe(listener: () => void) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Null when the read fails. For Apple Health the error is the only sign of a locked phone: iOS can say its data is available and still refuse. */
async function readable<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

export type HealthSync = ReturnType<typeof createHealthSync>;
