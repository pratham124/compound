import {
  SyncBatchResults,
  SyncPullPage,
  type SyncChange,
  type SyncCursor,
} from '@compound/contracts';
import type { z } from 'zod';

import { sendRequest, type ServerConnection, type ServerRequest } from '../api/request.ts';
import type { PullResult, UploadResult } from './syncRunner.ts';

type SyncConnection = ServerConnection & { signal: AbortSignal };

export type UploadRequest = SyncConnection & { changes: SyncChange[] };

export type DownloadRequest = SyncConnection & { kind: string; after: SyncCursor | null };

/** The parsed body of a success, or null for a 401. Any other answer throws, so the runner keeps its place and retries. */
async function callSync<T>(
  connection: SyncConnection,
  request: ServerRequest,
  schema: z.ZodType<T>,
): Promise<T | null> {
  const answer = await sendRequest(connection, request);

  if (answer.kind === 'success') {
    return schema.parse(answer.body);
  }

  if (answer.status === 401) {
    return null;
  }

  throw new Error(`The server answered ${answer.status}`);
}

export async function uploadChanges({
  changes,
  ...connection
}: UploadRequest): Promise<UploadResult> {
  const answer = await callSync(
    connection,
    { path: '/sync/changes', method: 'POST', body: { changes } },
    SyncBatchResults,
  );

  return answer === null
    ? { status: 'unauthenticated' }
    : { status: 'uploaded', outcomes: answer.results };
}

export async function downloadChanges({
  kind,
  after,
  ...connection
}: DownloadRequest): Promise<PullResult> {
  const page = await callSync(
    connection,
    { path: '/sync/changes', query: after === null ? { kind } : { kind, after } },
    SyncPullPage,
  );

  return page === null ? { status: 'unauthenticated' } : { status: 'pulled', page };
}
