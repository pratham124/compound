import { sendRequest, type ServerConnection } from './request.ts';

const TIMEOUT_MS = 15_000;

function connection(overrides: Partial<ServerConnection>): ServerConnection {
  return {
    baseUrl: 'http://localhost:3000',
    cookie: 'session=abc',
    fetch: async () => Response.json({}),
    timeoutMs: TIMEOUT_MS,
    ...overrides,
  };
}

/** Never answers, and fails only when its signal aborts, as a hung connection does. */
const hangingFetch: typeof globalThis.fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
  });

beforeEach(() => jest.useFakeTimers());

afterEach(() => jest.useRealTimers());

test.each([undefined, ''])('refuses to send when the server address is %p', async (baseUrl) => {
  await expect(sendRequest(connection({ baseUrl }), { path: '/me' })).rejects.toThrow(
    'EXPO_PUBLIC_API_URL',
  );
});

test('gives up on a request that is never answered once the timeout passes, and not before', async () => {
  let gaveUp = false;

  const sending = sendRequest(connection({ fetch: hangingFetch }), { path: '/me' }).catch(
    (error) => {
      gaveUp = true;

      return error;
    },
  );

  await jest.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
  expect(gaveUp).toBe(false);

  await jest.advanceTimersByTimeAsync(1);
  expect(await sending).toEqual(new Error('aborted'));
});

test.each([
  ['empty', ''],
  ['not JSON', '<html>Bad gateway</html>'],
])('reports the status of a failure whose body is %s', async (_body, text) => {
  await expect(
    sendRequest(connection({ fetch: async () => new Response(text, { status: 502 }) }), {
      path: '/me',
    }),
  ).resolves.toEqual({ kind: 'failure', status: 502 });
});

test.each<[string, typeof globalThis.fetch]>([
  ['a success', async () => Response.json({})],
  ['a failure status', async () => new Response('', { status: 401 })],
  ['a success that is not JSON', async () => new Response('<html>')],
  [
    'a network failure',
    async () => {
      throw new TypeError('Network request failed');
    },
  ],
])('after %s leaves no timer running and stops listening for a cancel', async (_ending, answer) => {
  const caller = new AbortController();
  const sent: (AbortSignal | null | undefined)[] = [];

  const fetch: typeof globalThis.fetch = async (input, init) => {
    sent.push(init?.signal);

    return answer(input, init);
  };

  await sendRequest(connection({ fetch, signal: caller.signal }), { path: '/me' }).catch(() => {});
  caller.abort();

  expect(jest.getTimerCount()).toBe(0);
  expect(sent.map((signal) => signal?.aborted)).toEqual([false]);
});

test('a success that is not JSON is an error, not an answer', async () => {
  await expect(
    sendRequest(connection({ fetch: async () => new Response('<html>') }), { path: '/me' }),
  ).rejects.toThrow(SyntaxError);
});
