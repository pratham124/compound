import {
  SyncBatchResults,
  SyncPullPage,
  type SyncChange,
  type SyncCursor,
} from '@compound/contracts';
import type { z } from 'zod';

import type { PullResult, UploadResult } from './syncRunner.ts';

type ServerRequest = {
  baseUrl: string | undefined;
  cookie: string;
  fetch: typeof globalThis.fetch;
  timeoutMs: number;
  signal: AbortSignal;
};

export type UploadRequest = ServerRequest & { changes: SyncChange[] };

export type DownloadRequest = ServerRequest & { kind: string; after: SyncCursor | null };

type Call<T> = { path: string; method: 'GET' | 'POST'; json?: string; answer: z.ZodType<T> };

/** The parsed body of a 200, or null for a 401. Any other answer throws, so the runner keeps its place and retries. */
async function callSync<T>(
  { baseUrl, cookie, fetch, timeoutMs, signal }: ServerRequest,
  { path, method, json, answer }: Call<T>,
): Promise<T | null> {
  if (baseUrl === undefined || baseUrl === '') {
    throw new Error('EXPO_PUBLIC_API_URL is not set');
  }

  // An abort listener added after the signal fired never runs.
  if (signal.aborted) {
    throw new Error('The request was stopped before it was sent');
  }

  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);

  signal.addEventListener('abort', abort);

  try {
    const response = await fetch(
      new URL(path, baseUrl).href,
      json === undefined
        ? { method, headers: { cookie }, signal: controller.signal }
        : {
            method,
            headers: { cookie, 'content-type': 'application/json' },
            body: json,
            signal: controller.signal,
          },
    );

    if (response.status === 401) {
      return null;
    }

    if (!response.ok) {
      throw new Error(`The server answered ${response.status}`);
    }

    const body: unknown = JSON.parse(await response.text());

    return answer.parse(body);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

export async function uploadChanges({ changes, ...request }: UploadRequest): Promise<UploadResult> {
  const answer = await callSync(request, {
    path: '/sync/changes',
    method: 'POST',
    json: JSON.stringify({ changes }),
    answer: SyncBatchResults,
  });

  return answer === null
    ? { status: 'unauthenticated' }
    : { status: 'uploaded', outcomes: answer.results };
}

export async function downloadChanges({
  kind,
  after,
  ...request
}: DownloadRequest): Promise<PullResult> {
  const query = new URLSearchParams(after === null ? { kind } : { kind, after });

  const page = await callSync(request, {
    path: `/sync/changes?${query.toString()}`,
    method: 'GET',
    answer: SyncPullPage,
  });

  return page === null ? { status: 'unauthenticated' } : { status: 'pulled', page };
}
