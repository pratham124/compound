import { createHealthApi } from './healthApi.ts';

const READ_AT = Date.UTC(2026, 11, 28, 7);

function apiAnswering(
  status: number,
  body: { lastSyncedAt?: number } | { id: string; name: string; email: string } = {},
) {
  const asked: { url: string; init: RequestInit | undefined }[] = [];

  const api = createHealthApi({
    baseUrl: 'http://localhost:3000',
    timeoutMs: 1000,
    fetch: async (input, init) => {
      asked.push({ url: new Request(input).url, init });

      return Response.json(body, { status });
    },
  });

  return { api, asked };
}

test('an upload goes to the server under the given session, and its answer says when it arrived', async () => {
  const { api, asked } = apiAnswering(200, { lastSyncedAt: READ_AT + 5 });

  const answer = await api.upload('session=abc', { readAt: READ_AT, steps: { days: [] } });

  expect(answer).toEqual({ kind: 'stored', status: { lastSyncedAt: READ_AT + 5 } });
  expect(asked).toEqual([
    {
      url: 'http://localhost:3000/me/health/uploads',
      init: expect.objectContaining({
        method: 'POST',
        headers: { cookie: 'session=abc', 'content-type': 'application/json' },
        body: JSON.stringify({ readAt: READ_AT, steps: { days: [] } }),
      }),
    },
  ]);
});

test.each([
  [401, { kind: 'signed-out' }],
  [400, { kind: 'refused' }],
  [413, { kind: 'refused' }],
])('a %i is an answer about this upload', async (status, answer) => {
  await expect(apiAnswering(status).api.upload('c', { readAt: READ_AT })).resolves.toEqual(answer);
});

test('a server error is no answer, so the upload is kept', async () => {
  await expect(apiAnswering(503).api.upload('c', { readAt: READ_AT })).rejects.toThrow('503');
});

test('asks the server whose session it is', async () => {
  const ada = '00000000-0000-4000-8000-000000000001';
  const { api, asked } = apiAnswering(200, { id: ada, name: 'Ada', email: 'ada@example.com' });

  await expect(api.whoIs('session=abc')).resolves.toBe(ada);
  expect(asked).toEqual([
    {
      url: 'http://localhost:3000/me',
      init: expect.objectContaining({ headers: { cookie: 'session=abc' } }),
    },
  ]);
});

test('a session nobody holds belongs to no one', async () => {
  await expect(apiAnswering(401).api.whoIs('c')).resolves.toBeNull();
});
