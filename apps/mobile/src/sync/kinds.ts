import type { SyncKey, UserId } from '@compound/contracts';

import type { LocalDatabase } from '../localDatabase/migrations.ts';

export type LoadedItem =
  | { status: 'ready'; body: unknown }
  | { status: 'gone' }
  | { status: 'invalid'; reason: 'invalid-body' | 'too-large' };

/** A downloaded item as the server stores it now, with the change that won it there. */
export type ReceivedItem = {
  userId: UserId;
  itemId: string;
  changedAt: number;
  key: SyncKey;
  body: unknown;
};

/**
 * A SQL condition and its parameters, true unless this phone holds a change to the item, queued or rejected, that is
 * newer than the received one. `receive` writes only where it holds, in the same statement as the write, so an edit made
 * while a download runs is never overwritten by an older one.
 */
export type NoNewerChangeHere = { sql: string; params: (string | number)[] };

export type ReceiveResult = 'stored' | 'skipped' | 'unreadable';

/**
 * What a feature describes to make one kind of item syncable: its name, how to read an item's body as it is now
 * when its outbox row uploads, and how to store an item the server sends down. The outbox, the cursors, the upload,
 * the download and idempotency are the sync module's, and a kind never touches them. `gone` drops the row (the item no
 * longer exists to send); `invalid` keeps it, rejected with its reason, without sending. Deletes are the sync module's
 * too: a kind never sees one, but its migration adds a trigger on `sync_deleted` that deletes the item's row.
 */
export type SyncKind = {
  kind: string;
  load: (db: LocalDatabase, item: { userId: UserId; itemId: string }) => Promise<LoadedItem>;
  /**
   * Stores a downloaded item without queuing it to upload, where `unlessNewerHere` holds. `stored` means the copy now
   * holds this change, written or already the same; `skipped` means it doesn't; `unreadable` means this app version
   * can't read the body, so the sync module keeps it to try again after an update.
   */
  receive: (
    db: LocalDatabase,
    item: ReceivedItem,
    unlessNewerHere: NoNewerChangeHere,
  ) => Promise<ReceiveResult>;
  /** Called after each downloaded page that stored or deleted any item, so what's on screen can be read again. */
  onDownloaded?: (userId: UserId) => void;
};
