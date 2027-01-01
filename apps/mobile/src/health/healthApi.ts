import { HealthSyncStatus, Me, type HealthUpload, type UserId } from '@compound/contracts';

import { sendRequest, type ServerConnection, type ServerRequest } from '../api/request.ts';

export type HealthApiOptions = Pick<ServerConnection, 'baseUrl' | 'fetch' | 'timeoutMs'>;

export type UploadAnswer =
  { kind: 'stored'; status: HealthSyncStatus } | { kind: 'refused' } | { kind: 'signed-out' };

const REFUSED = [400, 413];

/** Compound's server, for health sync. Each call throws when no usable answer came back (offline, a timeout, a 5xx). */
export function createHealthApi(options: HealthApiOptions) {
  async function ask(cookie: string, request: ServerRequest) {
    return sendRequest({ ...options, cookie }, request);
  }

  return {
    /** Whose session the cookie is, or null when it is nobody's. */
    async whoIs(cookie: string): Promise<UserId | null> {
      const answer = await ask(cookie, { path: '/me' });

      if (answer.kind === 'success') {
        return Me.parse(answer.body).id;
      }

      if (answer.status === 401) {
        return null;
      }

      throw new Error(`The server answered ${answer.status}`);
    },

    async upload(cookie: string, upload: HealthUpload): Promise<UploadAnswer> {
      const answer = await ask(cookie, {
        path: '/me/health/uploads',
        method: 'POST',
        body: upload,
      });

      if (answer.kind === 'success') {
        return { kind: 'stored', status: HealthSyncStatus.parse(answer.body) };
      }

      if (answer.status === 401) {
        return { kind: 'signed-out' };
      }

      if (REFUSED.includes(answer.status)) {
        return { kind: 'refused' };
      }

      throw new Error(`The server answered ${answer.status}`);
    },

    async syncStatus(cookie: string): Promise<HealthSyncStatus> {
      const answer = await ask(cookie, { path: '/me/health/sync-status' });

      if (answer.kind === 'failure') {
        throw new Error(`The server answered ${answer.status}`);
      }

      return HealthSyncStatus.parse(answer.body);
    },
  };
}

export type HealthApi = ReturnType<typeof createHealthApi>;
