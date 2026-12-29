import type { UserId } from '@compound/contracts';
import { z } from 'zod';

import type { UserQuery } from '../identity/profileStore.ts';

export type SyncTarget = { userId: UserId; itemId: string };

export type SyncWrite = (query: UserQuery, target: SyncTarget) => Promise<void>;

/**
 * What a module describes to make one kind of item syncable: its name, the shape of its body and how to store the
 * winning version. The sync module owns the protocol, idempotency and last-write-wins; `write` runs only for a change
 * that has already won, inside the request's transaction, and replaces the stored item with `body`.
 */
export type SyncKind<Body> = {
  kind: string;
  body: z.ZodType<Body>;
  write: (query: UserQuery, item: SyncTarget & { body: Body }) => Promise<void>;
  /**
   * Deletes the stored item, which may never have arrived. Runs like `write`, for a delete that has already won; no
   * `write` follows it. Left out by a kind whose items can't be deleted, whose deletes are refused as `invalid-body`.
   */
  remove?: SyncWrite;
  /**
   * A SQL expression giving the stored item as one json value shaped like `body`, for the `sync_versions` row `v`
   * (`v.user_id`, `v.item_id`). It runs inside the download's single statement, so the item and the change that won it
   * come from one snapshot.
   */
  storedBody: string;
};

/** A kind as the sync module sees it: parsing a change's body gives the write that stores it. */
export type RegisteredKind = {
  kind: string;
  change: z.ZodType<SyncWrite>;
  remove: SyncWrite | null;
  storedBody: string;
  stored: z.ZodType<unknown>;
};

export function defineSyncKind<Body>({
  kind,
  body,
  write,
  remove,
  storedBody,
}: SyncKind<Body>): RegisteredKind {
  return {
    kind,
    change: body.transform(
      (parsed): SyncWrite =>
        (query, target) =>
          write(query, { ...target, body: parsed }),
    ),
    remove: remove ?? null,
    storedBody,
    stored: body,
  };
}
