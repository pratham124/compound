import type { CrashReportingOptions } from './crashReporting.ts';
import { SentryDsn } from './sentryDsn.ts';

type Transport = ReturnType<NonNullable<CrashReportingOptions['transport']>>;

const flush = jest.fn<Promise<boolean>, []>();

const sentIds: unknown[] = [];

let sendTestError: typeof import('./testReports.ts').sendTestError;

const transport = (): Transport => ({
  send: ([header]) => {
    sentIds.push(header.event_id);

    return Promise.resolve({});
  },
  flush,
});

beforeAll(() => {
  // The SDK starts a clean-up interval when it loads, which would keep Jest from exiting.
  jest.useFakeTimers();

  const reporter = jest.requireActual<typeof import('./crashReporting.ts')>('./crashReporting.ts');

  ({ sendTestError } = jest.requireActual<typeof import('./testReports.ts')>('./testReports.ts'));

  jest.useRealTimers();

  reporter.startCrashReporting({
    reporting: {
      kind: 'on',
      via: 'javascript',
      dsn: SentryDsn.parse('https://key@o1.ingest.sentry.io/1'),
      environment: 'development',
      release: 'com.pratham124.compound@1.0.0+1',
      dist: '1',
    },
    facts: { appVersion: '1.0.0', osName: 'Android', osVersion: '16' },
    transport,
  });
});

beforeEach(() => {
  sentIds.length = 0;
});

test.each([
  ['finishes', () => Promise.resolve(true), 'handed to Sentry as'],
  ['fails', () => Promise.resolve(false), 'NOT confirmed as sent:'],
])(
  'when the handoff to Sentry %s, the check says so with the event id',
  async (_how, answer, text) => {
    flush.mockImplementation(answer);

    expect(await sendTestError()).toBe(`${text} ${String(sentIds[0])}`);
  },
);

test('tapping twice sends both errors, though Sentry drops one that repeats the last', async () => {
  flush.mockResolvedValue(true);

  const lines = await Promise.all([1, 2].map(() => sendTestError()));

  expect(sentIds).toHaveLength(2);
  expect(lines).toEqual(sentIds.map((id) => `handed to Sentry as ${String(id)}`));
});

test('a handoff that never finishes is given up on, and the event id still shows', async () => {
  flush.mockImplementation(() => new Promise<boolean>(() => {}));

  expect(await sendTestError(50)).toBe(`NOT confirmed as sent: ${String(sentIds[0])}`);
});
