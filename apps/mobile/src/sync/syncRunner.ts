import {
  SYNC_BATCH_MAX_BYTES,
  SYNC_BATCH_MAX_CHANGES,
  type SyncChange,
  type SyncCursor,
  type SyncOutcome,
  type SyncPullPage,
  type UserId,
} from '@compound/contracts';

import type { LocalDatabase } from '../localDatabase/migrations.ts';
import { createCursors } from './cursors.ts';
import { allOf, createHeldChanges, createUnreadable } from './downloadState.ts';
import { createDeletedItems } from './deletedItems.ts';
import type { LoadedItem, SyncKind } from './kinds.ts';
import { createOutbox, type OutboxRow } from './outbox.ts';

export type UploadResult =
  { status: 'uploaded'; outcomes: SyncOutcome[] } | { status: 'unauthenticated' };

/** Sends one batch. Throws when the change may not have reached the server (offline, a timeout, a 5xx), so the rows stay. */
export type Upload = (changes: SyncChange[], signal: AbortSignal) => Promise<UploadResult>;

export type PullResult = { status: 'pulled'; page: SyncPullPage } | { status: 'unauthenticated' };

/** Asks for one page of a kind after the cursor. Throws when no page came back (offline, a timeout, a 5xx). */
export type Pull = (
  request: { kind: string; after: SyncCursor | null },
  signal: AbortSignal,
) => Promise<PullResult>;

/** Something that can tell the runner to try now, such as the phone coming back online. Returns its unsubscribe. */
export type WakeUp = (kick: () => void) => () => void;

export type SyncRunnerOptions = {
  db: LocalDatabase;
  userId: UserId;
  kinds: readonly SyncKind[];
  upload: Upload;
  pull: Pull;
  appVersion: string;
  wakeUps: readonly WakeUp[];
  retryDelaysMs?: readonly number[];
};

type PassResult = 'done' | 'failed' | 'unauthenticated' | 'stopped';

const RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 300_000];

function utf8Length(text: string) {
  let bytes = 0;

  for (const character of text) {
    const point = character.codePointAt(0) ?? 0;

    bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
  }

  return bytes;
}

/**
 * Uploads one person's outbox, one batch at a time, until it is empty. One pass runs at a time; a kick during a pass
 * runs another pass after it, so a change queued mid-upload isn't left for the next wake-up. A failed pass retries
 * with backoff. `stop` (sign-out or an account switch) aborts the upload or download in flight and leaves its rows queued.
 */
export function createSyncRunner({
  db,
  userId,
  kinds,
  upload,
  pull,
  appVersion,
  wakeUps,
  retryDelaysMs = RETRY_DELAYS_MS,
}: SyncRunnerOptions) {
  const outbox = createOutbox(db, userId);
  const cursors = createCursors(db, userId);
  const held = createHeldChanges(db, userId);
  const unreadable = createUnreadable(db, userId);
  const deletedItems = createDeletedItems(db, userId);
  const byKind = new Map(kinds.map((kind) => [kind.kind, kind]));
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = false;
  let failures = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: AbortController | null = null;
  let retriedRejected = false;
  let rereadUnreadable = false;

  async function batchFrom(rows: OutboxRow[]) {
    const batch: SyncChange[] = [];
    let bytes = 0;

    for (const row of rows) {
      const kind = byKind.get(row.kind);

      if (kind === undefined) {
        await outbox.reject(row.key, 'unknown-kind', appVersion);
        continue;
      }

      const loaded: LoadedItem = row.deleted
        ? { status: 'ready', body: null }
        : await kind.load(db, { userId, itemId: row.itemId });

      switch (loaded.status) {
        case 'gone':
          await outbox.remove(row.key);
          break;
        case 'invalid':
          await outbox.reject(row.key, loaded.reason, appVersion);
          break;
        case 'ready': {
          const change: SyncChange = {
            key: row.key,
            kind: row.kind,
            itemId: row.itemId,
            changedAt: row.changedAt,
            body: loaded.body,
          };

          const size = utf8Length(JSON.stringify(change));

          if (batch.length > 0 && bytes + size > SYNC_BATCH_MAX_BYTES) {
            return batch;
          }

          batch.push(change);
          bytes += size;
          break;
        }

        default: {
          const _exhaustive: never = loaded;

          return _exhaustive;
        }
      }
    }

    return batch;
  }

  /**
   * An applied or stale row's change is recorded as held: the copy holds it or something newer. A stale answer also
   * downloads its kind again from the start, because the change that beat it may already be behind the cursor; if
   * the stale row was this phone's own change replayed after a lost answer, the held record keeps that download from
   * replacing the copy.
   */
  async function settle(outcomes: readonly SyncOutcome[], batch: readonly SyncChange[]) {
    for (const outcome of outcomes) {
      const change = batch.find(({ key }) => key === outcome.key);

      switch (outcome.outcome) {
        case 'applied':
        case 'stale':
          await outbox.remove(outcome.key);

          if (change !== undefined) {
            await held.record({
              kind: change.kind,
              itemId: change.itemId,
              changedAt: change.changedAt,
              key: change.key,
            });
          }

          if (outcome.outcome === 'stale' && change !== undefined) {
            await cursors.clear(change.kind);
          }

          break;
        case 'rejected':
          await outbox.reject(outcome.key, outcome.reason, appVersion);
          break;
        default: {
          const _exhaustive: never = outcome;

          return _exhaustive;
        }
      }
    }
  }

  async function send<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();

    inFlight = controller;

    return request(controller.signal).finally(() => {
      inFlight = null;
    });
  }

  /** Each page's items are stored before its cursor, so a page cut short by a crash is asked for again, not skipped. */
  async function download(kind: SyncKind): Promise<PassResult> {
    for (;;) {
      const after = await cursors.get(kind.kind);
      const result = await send((signal) => pull({ kind: kind.kind, after }, signal));

      if (stopped) {
        return 'stopped';
      }

      if (result.status === 'unauthenticated') {
        return 'unauthenticated';
      }

      const { items, cursor, more } = result.page;

      // A server that says more follows without advancing the cursor would otherwise be asked the same page forever.
      if (more && (cursor === null || cursor === after)) {
        return 'failed';
      }

      let changed = false;

      for (const item of items) {
        const change = { kind: kind.kind, ...item };

        if (item.body === null) {
          if (await deletedItems.receive(change)) {
            changed = true;
          }

          continue;
        }

        const received = await kind.receive(
          db,
          { userId, ...item },
          allOf(
            outbox.noNewerChangeHere(change),
            held.notHeld(change),
            deletedItems.notDeleted(change),
          ),
        );

        switch (received) {
          case 'stored':
            changed = true;
            await outbox.removeClockRejectedForItem(change);
            await held.record(change);
            break;
          case 'skipped':
            break;
          case 'unreadable':
            await unreadable.park({ kind: kind.kind, itemId: item.itemId, appVersion });
            break;
          default: {
            const _exhaustive: never = received;

            void _exhaustive;
          }
        }
      }

      if (cursor !== null) {
        await cursors.set(kind.kind, cursor);
      }

      if (changed) {
        kind.onDownloaded?.(userId);
      }

      if (!more) {
        return 'done';
      }
    }
  }

  async function downloadAll(): Promise<PassResult> {
    // An updated app may read what the previous one couldn't, and the cursor has moved past those items.
    if (!rereadUnreadable) {
      for (const kind of await unreadable.kindsToDownloadAgain(appVersion)) {
        await cursors.clear(kind);
      }

      rereadUnreadable = true;
    }

    for (const kind of kinds) {
      const result = await download(kind);

      if (result !== 'done') {
        return result;
      }
    }

    return 'done';
  }

  /**
   * Uploads first, so the download that follows already reflects this phone's own changes. A failed upload still lets
   * the download run: its rows stay queued, and the download never overwrites them with an older version.
   */
  async function pass(): Promise<PassResult> {
    const uploaded = await uploadAll().catch((): PassResult => (stopped ? 'stopped' : 'failed'));

    if (stopped) {
      return 'stopped';
    }

    if (uploaded === 'stopped' || uploaded === 'unauthenticated') {
      return uploaded;
    }

    const downloaded = await downloadAll();

    return downloaded === 'done' ? uploaded : downloaded;
  }

  async function uploadAll(): Promise<PassResult> {
    if (!retriedRejected) {
      await outbox.retryRejectedFromOtherVersions(appVersion);
      retriedRejected = true;
    }

    for (;;) {
      const rows = await outbox.pending(SYNC_BATCH_MAX_CHANGES);

      if (stopped) {
        return 'stopped';
      }

      if (rows.length === 0) {
        return 'done';
      }

      const batch = await batchFrom(rows);

      if (batch.length === 0) {
        continue;
      }

      const result = await send((signal) => upload(batch, signal));

      if (stopped) {
        return 'stopped';
      }

      if (result.status === 'unauthenticated') {
        return 'unauthenticated';
      }

      await settle(result.outcomes, batch);

      // A server that answered without settling anything would otherwise be asked the same batch forever.
      if (!result.outcomes.some((outcome) => batch.some((change) => change.key === outcome.key))) {
        return 'failed';
      }
    }
  }

  function scheduleRetry() {
    const delay = retryDelaysMs[Math.min(failures, retryDelaysMs.length - 1)] ?? 0;

    failures += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      start();
    }, delay);
  }

  async function run() {
    let result: PassResult;

    // A kick during a failed pass is news (the network came back), so it is tried now rather than after the backoff.
    do {
      again = false;
      result = await pass().catch((): PassResult => (stopped ? 'stopped' : 'failed'));
    } while (again && (result === 'done' || result === 'failed'));

    running = null;

    if (result === 'done') {
      failures = 0;
    } else if (result === 'failed') {
      scheduleRetry();
    }
  }

  /** A wake-up from outside (back online, a finish, the app in front) starts over from the shortest retry delay. */
  function kick() {
    failures = 0;
    start();
  }

  function start() {
    if (stopped) {
      return;
    }

    if (running !== null) {
      again = true;

      return;
    }

    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }

    running = run();
  }

  const unsubscribes = wakeUps.map((wakeUp) => wakeUp(kick));

  return {
    kick,
    /** Resolves when the pass running now (if any) has finished. */
    settled: () => running ?? Promise.resolve(),
    stop() {
      stopped = true;
      inFlight?.abort();

      if (retryTimer !== null) {
        clearTimeout(retryTimer);
      }

      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    },
  };
}

export type SyncRunner = ReturnType<typeof createSyncRunner>;
