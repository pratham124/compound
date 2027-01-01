import { HealthSyncStatus, Me, type HealthUpload, type UserId } from '@compound/contracts';

export type HealthApiOptions = {
  baseUrl: string | undefined;
  fetch: typeof globalThis.fetch;
  timeoutMs: number;
};

export type UploadAnswer =
  { kind: 'stored'; status: HealthSyncStatus } | { kind: 'refused' } | { kind: 'signed-out' };

const REFUSED = [400, 413];

/** Compound's server, for health sync. Each call throws when no usable answer came back (offline, a timeout, a 5xx). */
export function createHealthApi({ baseUrl, fetch, timeoutMs }: HealthApiOptions) {
  async function sendRequest(path: string, cookie: string, upload?: HealthUpload) {
    if (baseUrl === undefined || baseUrl === '') {
      throw new Error('EXPO_PUBLIC_API_URL is not set');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const request: RequestInit =
      upload === undefined
        ? { headers: { cookie } }
        : {
            method: 'POST',
            headers: { cookie, 'content-type': 'application/json' },
            body: JSON.stringify(upload),
          };

    try {
      const response = await fetch(new URL(path, baseUrl).href, {
        ...request,
        signal: controller.signal,
      });

      if (response.ok) {
        const body: unknown = JSON.parse(await response.text());

        return { status: response.status, body };
      }

      if (response.status === 401 || REFUSED.includes(response.status)) {
        return { status: response.status, body: null };
      }

      throw new Error(`The server answered ${response.status}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    /** Whose session the cookie is, or null when it is nobody's. */
    async whoIs(cookie: string): Promise<UserId | null> {
      const { status, body } = await sendRequest('/me', cookie);

      return status === 401 ? null : Me.parse(body).id;
    },

    async upload(cookie: string, upload: HealthUpload): Promise<UploadAnswer> {
      const { status, body } = await sendRequest('/me/health/uploads', cookie, upload);

      if (status === 401) {
        return { kind: 'signed-out' };
      }

      return REFUSED.includes(status)
        ? { kind: 'refused' }
        : { kind: 'stored', status: HealthSyncStatus.parse(body) };
    },

    async syncStatus(cookie: string): Promise<HealthSyncStatus> {
      return HealthSyncStatus.parse((await sendRequest('/me/health/sync-status', cookie)).body);
    },
  };
}

export type HealthApi = ReturnType<typeof createHealthApi>;
