export type ServerConnection = {
  baseUrl: string | undefined;
  cookie: string;
  fetch: typeof globalThis.fetch;
  timeoutMs: number;
  /** Cancels the request, before it is sent or while it runs. */
  signal?: AbortSignal;
};

export type ServerRequest = {
  path: string;
  query?: Readonly<Record<string, string>>;
} & ({ method?: 'GET' } | { method: 'POST' | 'PUT'; body: unknown });

export type ServerAnswer = { kind: 'success'; body: unknown } | { kind: 'failure'; status: number };

/**
 * Asks Compound's server once, and never retries. What a failure status means is up to the caller. Throws when no usable
 * answer came back: offline, a timeout, a cancel, or a success whose body isn't JSON.
 */
export async function sendRequest(
  { baseUrl, cookie, fetch, timeoutMs, signal }: ServerConnection,
  { path, query = {}, ...request }: ServerRequest,
): Promise<ServerAnswer> {
  if (baseUrl === undefined || baseUrl === '') {
    throw new Error('EXPO_PUBLIC_API_URL is not set');
  }

  // An abort listener added after the signal fired never runs.
  if (signal?.aborted === true) {
    throw new Error('The request was stopped before it was sent');
  }

  const url = new URL(path, baseUrl);

  for (const [name, value] of Object.entries(query)) {
    url.searchParams.set(name, value);
  }

  const init: RequestInit =
    'body' in request
      ? {
          method: request.method,
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify(request.body),
        }
      : { method: 'GET', headers: { cookie } };

  // AbortSignal.timeout and AbortSignal.any aren't available on every React Native runtime.
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);

  signal?.addEventListener('abort', abort);

  try {
    const response = await fetch(url.href, { ...init, signal: controller.signal });

    if (!response.ok) {
      return { kind: 'failure', status: response.status };
    }

    const body: unknown = JSON.parse(await response.text());

    return { kind: 'success', body };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
