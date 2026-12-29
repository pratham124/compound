import { SyncCursor, type SyncPulledItem } from '@compound/contracts';

import type { Pull, Upload } from './syncRunner.ts';

/**
 * Keeps each item's newest change by (changedAt, key), with a delete (a null body) newer than every edit, as the
 * server's claim does; numbers each win, and sends down what won after the cursor. `edit` is another device's upload.
 */
export function lastWriteWinsServer() {
  const stored = new Map<string, SyncPulledItem & { seq: number }>();
  let seq = 0;

  function outranks(item: SyncPulledItem, current: SyncPulledItem) {
    if ((item.body === null) !== (current.body === null)) {
      return item.body === null;
    }

    return (
      item.changedAt > current.changedAt ||
      (item.changedAt === current.changedAt && item.key > current.key)
    );
  }

  function claim(item: SyncPulledItem) {
    const current = stored.get(item.itemId);
    const newer = current === undefined || outranks(item, current);

    if (newer) {
      seq += 1;
      stored.set(item.itemId, { ...item, seq });
    }

    return newer;
  }

  const upload: Upload = async (changes) => ({
    status: 'uploaded',
    outcomes: changes.map(({ key, itemId, changedAt, body }) => ({
      key,
      outcome: claim({ key, itemId, changedAt, body }) ? ('applied' as const) : ('stale' as const),
    })),
  });

  const pull: Pull = async ({ after }) => {
    const from = after === null ? 0 : Number(after.split('.')[0]);

    const items = [...stored.values()]
      .filter((item) => item.seq > from)
      .toSorted((a, b) => a.seq - b.seq);

    const last = items.at(-1);

    return {
      status: 'pulled',
      page: {
        items: items.map(({ seq: _seq, ...item }) => item),
        cursor: last === undefined ? after : SyncCursor.parse(`${last.seq}.${last.itemId}`),
        more: false,
      },
    };
  };

  return { upload, pull, edit: claim, stored };
}
