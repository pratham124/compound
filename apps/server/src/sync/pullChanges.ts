import {
  SYNC_PULL_PAGE_MAX,
  SyncCursor,
  SyncKey,
  UuidV7,
  type SyncPullPage,
  type UserId,
} from '@compound/contracts';
import type pg from 'pg';
import { z } from 'zod';

import { withUser } from '../identity/profileStore.ts';
import type { RegisteredKind } from './kinds.ts';

const START = { seq: -1, itemId: '00000000-0000-0000-0000-000000000000' };

const Version = z.object({
  seq: z.coerce.number().int().nonnegative(),
  item_id: UuidV7,
  changed_at: z.date(),
  change_key: SyncKey,
  deleted: z.boolean(),
  body: z.unknown(),
});

function position(cursor: SyncCursor | undefined) {
  if (cursor === undefined) {
    return START;
  }

  const [seq = '', itemId = ''] = cursor.split('.');

  return { seq: Number(seq), itemId };
}

function cursorAt({ seq, item_id }: { seq: number; item_id: string }) {
  return SyncCursor.parse(`${seq}.${item_id}`);
}

export type SyncPullLog = { event: 'sync_pull_unreadable'; kind: string };

/** Where a stored body its kind's schema now refuses is reported: only the kind, never the body or the person. */
export type SyncPullLogger = { warn: (fields: SyncPullLog, message: string) => void };

type PullChanges = {
  pool: pg.Pool;
  userId: UserId;
  kind: RegisteredKind;
  after: SyncCursor | undefined;
  log: SyncPullLogger;
};

/**
 * One page of a person's items of one kind whose winning change came after `after`, each with that change and the item
 * as it is stored now, or a null body when that change deleted it.
 *
 * Taking one more row than the page holds tells whether another page follows. A stored body the
 * kind's schema now refuses (it was valid when stored, and the schema has since tightened) is sent as stored and
 * reported, rather than failing the page: failing it would stop every later item of the kind for the person.
 */
export function pullChanges({
  pool,
  userId,
  kind,
  after,
  log,
}: PullChanges): Promise<SyncPullPage> {
  const from = position(after);

  function itemFrom(row: z.infer<typeof Version>) {
    const change = {
      itemId: row.item_id,
      changedAt: row.changed_at.getTime(),
      key: row.change_key,
    };

    if (row.deleted) {
      return { ...change, body: null };
    }

    const parsed = kind.stored.safeParse(row.body);

    if (!parsed.success) {
      log.warn(
        { event: 'sync_pull_unreadable', kind: kind.kind },
        'stored sync body no longer matches its kind',
      );
    }

    return { ...change, body: parsed.success ? parsed.data : row.body };
  }

  return withUser(pool, userId, async (query) => {
    const result = await query(
      `select v.seq, v.item_id, v.changed_at, v.change_key, v.deleted,
              case when v.deleted then null else ${kind.storedBody} end as body
         from sync_versions v
        where v.user_id = $1 and v.kind = $2 and (v.seq, v.item_id) > ($3, $4)
        order by v.seq, v.item_id
        limit $5`,
      [userId, kind.kind, from.seq, from.itemId, SYNC_PULL_PAGE_MAX + 1],
    );

    const rows = z.array(Version).parse(result.rows);
    const page = rows.slice(0, SYNC_PULL_PAGE_MAX);
    const last = page.at(-1);

    return {
      items: page.filter((row) => row.deleted || row.body !== null).map(itemFrom),
      cursor: last === undefined ? (after ?? null) : cursorAt(last),
      more: rows.length > SYNC_PULL_PAGE_MAX,
    };
  });
}
