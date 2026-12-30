import { SentryDsn } from './sentryDsn.ts';

test.each([
  ['from sentry.io', 'https://0123abcd@o1.ingest.us.sentry.io/4501'],
  ['with the lowest port', 'https://key@sentry.example.com:1/4501'],
  ['with the highest port', 'https://key@sentry.example.com:65535/4501'],
  ['under a path', 'https://key@example.com/sentry/4501'],
])('a DSN %s is accepted', (_example, dsn) => {
  expect(SentryDsn.parse(dsn)).toBe(dsn);
});

test.each([
  ['no encryption', 'http://key@o1.ingest.sentry.io/1'],
  ['no public key', 'https://sentry.io/4501'],
  ['no project number', 'https://key@o1.ingest.sentry.io/compound'],
  ['a secret in it', 'https://key:secret@o1.ingest.sentry.io/1'],
  ['a gap in its host', 'https://key@o1..sentry.io/1'],
  ['port 0', 'https://key@o1.ingest.sentry.io:0/1'],
  ['a port just out of range', 'https://key@o1.ingest.sentry.io:65536/1'],
  ['port 99999', 'https://key@o1.ingest.sentry.io:99999/1'],
])('a DSN with %s is refused', (_problem, dsn) => {
  expect(SentryDsn.safeParse(dsn).success).toBe(false);
});
