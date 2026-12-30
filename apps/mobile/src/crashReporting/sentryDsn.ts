import { z } from 'zod';

const DSN = /^https:\/\/\w+@[\w-]+(?:\.[\w-]+)*(?::(?<port>\d+))?(?:\/[\w.-]+)*\/\d+$/;

function isUsable(dsn: string) {
  const match = DSN.exec(dsn);

  if (match === null) {
    return false;
  }

  const port = Number(match.groups?.['port'] ?? 443);

  return port >= 1 && port <= 65535;
}

/**
 * `https://<public key>@<host>/<project number>`. The old form with a secret after the key isn't accepted, because
 * anyone can read the DSN out of an installed app.
 */
export const SentryDsn = z
  .string()
  .refine(isUsable, 'not a usable Sentry DSN')
  .brand<'SentryDsn'>();

export type SentryDsn = z.infer<typeof SentryDsn>;
