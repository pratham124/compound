import { HealthSyncStatus, HealthUpload, Unauthenticated, UserId } from '@compound/contracts';
import type {
  FastifyPluginAsync,
  FastifyRequest,
  FastifySchema,
  FastifySchemaCompiler,
} from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type pg from 'pg';

import { withUser } from '../identity/profileStore.ts';
import { readSyncStatus, storeUpload } from './healthStore.ts';

export type HealthOptions = {
  apiPool: pg.Pool;
  signedInUserId: (request: FastifyRequest) => Promise<UserId | null>;
};

const USER_ID = 'healthUserId';

function userIdOf(request: FastifyRequest) {
  return UserId.parse(request.getDecorator<unknown>(USER_ID));
}

/** The shared validator describes every bad item in the answer and the log, so a bad upload could make both huge. */
const uploadValidator: FastifySchemaCompiler<FastifySchema> = () => (body) => {
  const upload = HealthUpload.safeParse(body);

  return upload.success
    ? { value: upload.data }
    : { error: new Error('The health upload is not valid') };
};

/** The person's own health data. `GET /health`, whether the server is running, is `../health.ts`. */
export const health: FastifyPluginAsync<HealthOptions> = async (
  app,
  { apiPool, signedInUserId },
) => {
  app.decorateRequest(USER_ID, null);

  // Before the body is read, so a request with no session costs no parsing.
  app.addHook('onRequest', async (request, reply) => {
    const userId = await signedInUserId(request);

    if (userId === null) {
      return reply.code(401).send({ error: 'unauthenticated' });
    }

    request.setDecorator(USER_ID, userId);
  });

  app.withTypeProvider<ZodTypeProvider>().post(
    '/me/health/uploads',
    {
      schema: { body: HealthUpload, response: { 200: HealthSyncStatus, 401: Unauthenticated } },
      validatorCompiler: uploadValidator,
    },
    async (request) =>
      storeUpload({ pool: apiPool, userId: userIdOf(request), upload: request.body }),
  );

  app
    .withTypeProvider<ZodTypeProvider>()
    .get(
      '/me/health/sync-status',
      { schema: { response: { 200: HealthSyncStatus, 401: Unauthenticated } } },
      async (request) => {
        const userId = userIdOf(request);

        return withUser(apiPool, userId, (query) => readSyncStatus(query, userId));
      },
    );
};
