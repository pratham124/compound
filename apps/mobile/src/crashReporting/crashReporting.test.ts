import { WorkoutBody } from '@compound/contracts';

import type { CrashReportingOptions } from './crashReporting.ts';
import { SentryDsn } from './sentryDsn.ts';

type Reporter = typeof import('./crashReporting.ts');

type SentrySdk = typeof import('@sentry/react-native');

type Transport = ReturnType<NonNullable<CrashReportingOptions['transport']>>;

type Envelope = Parameters<Transport['send']>[0];

const SEEDS = {
  email: 'seed.person@example.com',
  name: 'Seedname Persson',
  signInCode: '918273',
  sessionToken: 'tok_seed_4f9a',
  exercise: 'Seed cable flye',
  weight: 137.25,
  restingHeartRate: 47.318,
  asleepMinutes: 26843.5,
  server: 'http://192.168.77.41:3000',
};

const SEEDED = JSON.stringify(SEEDS);

const ALLOWED_FIELDS = new Set([
  'event_id',
  'timestamp',
  'level',
  'platform',
  'release',
  'dist',
  'environment',
  'sdk',
  'message',
  'tags',
  'contexts',
  'exception',
  'debug_meta',
]);

const ANDROID_CONTEXTS = {
  app: { app_version: '1.0.0', app_build: '1' },
  os: { name: 'Android', version: '16' },
  device: { model: 'Pixel 9' },
};

const sent: Envelope[] = [];

let sentry: SentrySdk;

let reporter: Reporter;

const transport = (): Transport => ({
  send: (envelope) => {
    sent.push(envelope);

    return Promise.resolve({});
  },
  flush: () => Promise.resolve(true),
});

/** Everything handed to the transport as text, attachments included. */
function sentText() {
  return JSON.stringify(sent, (_key, value) =>
    value instanceof Uint8Array ? String.fromCharCode(...value) : value,
  );
}

/** What was sent, as it reads after serializing, which drops fields set to undefined. */
function sentItems() {
  const items = [];

  for (const [, contents] of sent) {
    for (const [header, body] of contents) {
      items.push({ type: header.type, body: JSON.parse(JSON.stringify(body)) });
    }
  }

  return items;
}

beforeAll(() => {
  // The SDK starts a clean-up interval when it loads, which would keep Jest from exiting.
  jest.useFakeTimers();
  sentry = jest.requireActual<SentrySdk>('@sentry/react-native');
  reporter = jest.requireActual<Reporter>('./crashReporting.ts');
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
    facts: { appVersion: '1.0.0', osName: 'Android', osVersion: '16', model: 'Pixel 9' },
    transport,
  });
});

beforeEach(() => {
  sent.length = 0;
});

function seedScope() {
  sentry.setUser({ id: SEEDS.sessionToken, email: SEEDS.email, username: SEEDS.name });
  sentry.setTag('exercise', SEEDS.exercise);
  sentry.setExtra('health', SEEDED);
  sentry.setContext('workout', SEEDS);
  sentry.addBreadcrumb({ category: 'fetch', message: SEEDED, data: SEEDS });
  sentry.getIsolationScope().clearAttachments();
  sentry.getIsolationScope().addAttachment({ filename: 'seed.json', data: SEEDED });
}

function expectNothingPersonalSent() {
  const text = sentText();

  expect(Object.values(SEEDS).filter((seed) => text.includes(String(seed)))).toEqual([]);

  for (const { type, body } of sentItems()) {
    expect(type).toBe('event');
    expect(Object.keys(body).filter((field) => !ALLOWED_FIELDS.has(field))).toEqual([]);
  }
}

function sentReport(eventId: string | undefined) {
  return sentItems().find(({ body }) => body.event_id === eventId)?.body;
}

/** A stack that still points at code, whatever else was taken out of the report. */
const USABLE_STACK = {
  frames: expect.arrayContaining([
    expect.objectContaining({ filename: 'app:///main.jsbundle', lineno: expect.any(Number) }),
  ]),
};

function namedError(name: string) {
  return Object.assign(new Error('named'), { name });
}

test('no report from a run full of personal data holds any of it', async () => {
  const quiet = jest.spyOn(console, 'log').mockImplementation(() => {});

  seedScope();
  console.log(SEEDED);

  const reports = [
    Object.assign(new Error(SEEDED), SEEDS),
    new Error('outer', { cause: new Error(SEEDED) }),
    SEEDED,
    SEEDS,
    namedError(SEEDS.email),
    new Error('outer', { cause: { name: SEEDS.sessionToken, message: 'inner' } }),
    // Message lines Sentry's parser would read as stack frames.
    new Error(`first line\n    at ${SEEDS.sessionToken} (https://example.invalid/app.js:1:25)`),
    new Error(`first line\n${SEEDS.signInCode}@https://example.invalid/app.js:1:456`),
    new Error(`first line\nhttps://example.invalid/app.js:${SEEDS.signInCode}:1`),
  ];

  for (const report of reports) {
    sentry.captureException(report);
  }

  // Shaped like an ordinary class name.
  const tokenNamed = sentry.captureException(namedError(SEEDS.sessionToken));

  sentry.captureMessage(SEEDED);
  // Sentry builds an error of its own from a message, to get a stack.
  sentry.captureMessage(
    `first line\n    at code (https://example.invalid/app.js:${SEEDS.signInCode}:1)`,
  );

  for (const fail of [
    () => JSON.parse(`${SEEDS.email} is not JSON`),
    () => WorkoutBody.parse({ startedAt: SEEDS.weight, exercises: SEEDS.exercise }),
  ]) {
    try {
      fail();
    } catch (error) {
      sentry.captureException(error);
    }
  }

  await sentry.flush();
  quiet.mockRestore();

  expect(sentItems()).toHaveLength(reports.length + 5);
  expectNothingPersonalSent();

  for (const { body } of sentItems()) {
    expect(body.exception.values[0].stacktrace).toEqual(USABLE_STACK);
  }

  expect(sentReport(tokenNamed)?.exception.values).toEqual([
    expect.objectContaining({ type: 'Error', stacktrace: USABLE_STACK }),
  ]);
});

// Sentry reports its own failures with everything on the scope, and skips beforeSend for them.
test('when Sentry fails on one error, that failure is scrubbed and an error caught meanwhile still arrives', async () => {
  let failProcessing = (_error: Error) => {};

  const processing = new Promise<null>((_resolve, reject) => {
    failProcessing = reject;
  });

  seedScope();

  const lost = sentry.withScope((scope) => {
    scope.addEventProcessor(() => processing);

    return sentry.captureException(new Error('lost'));
  });

  const ordinary = sentry.captureException(new RangeError(SEEDED));

  failProcessing(new Error(SEEDED));
  await sentry.flush();

  expect(sentItems()).toHaveLength(2);
  expect(sentReport(lost)).toBeUndefined();

  expect(sentReport(ordinary)?.exception.values).toEqual([
    expect.objectContaining({ type: 'RangeError', stacktrace: USABLE_STACK }),
  ]);

  expect(sentItems().map(({ body }) => body.exception.values[0].mechanism)).toContainEqual({
    type: 'internal',
    handled: false,
  });

  expectNothingPersonalSent();
});

test('an event the scrubber cannot read is dropped, not sent as it is', async () => {
  seedScope();

  sentry.withScope((scope) => {
    scope.addEventProcessor((event) =>
      Object.assign(event, {
        exception: { values: [{ stacktrace: { frames: [{ filename: 5 }] } }] },
      }),
    );
    sentry.captureException(new Error(SEEDED));
  });

  await sentry.flush();

  expect(sentItems()).toEqual([]);
});

const COMPILED_STACK = {
  frame: (position: string) => `    at code (address at /main.jsbundle:${position})`,
  real: '    at saveSet (address at /private/var/Compound.app/main.jsbundle:1:9001)\n    at next (native)',
  position: { lineno: 1, colno: 9001 },
};

const DEVELOPMENT_STACK = {
  frame: (position: string) => `    at code (http://localhost:8082/index.bundle:${position})`,
  real: '    at saveSet (http://localhost:8082/index.bundle:9:12)\n    at next (native)',
  position: { lineno: 9, colno: 12 },
};

test.each([
  ['a compiled app', COMPILED_STACK],
  ['a development app', DEVELOPMENT_STACK],
])(
  'in %s, a message that imitates real stack frames sends neither its numbers nor its frames',
  async (_app, { frame, real, position }) => {
    const message = `first line\n${frame(`${SEEDS.signInCode}:1`)}\n${frame(`1:${SEEDS.signInCode}`)}`;

    const imitating = () =>
      Object.assign(new Error(message), { stack: `Error: ${message}\n${real}` });

    // Its own frame, because Sentry drops a second report that repeats the one before it.
    const outer = Object.assign(new Error('outer', { cause: imitating() }), {
      stack: `Error: outer\n${frame('7:7')}`,
    });

    const alone = sentry.captureException(imitating());
    const asCause = sentry.captureException(outer);

    await sentry.flush();

    const frames = [
      expect.objectContaining({ filename: 'native' }),
      expect.objectContaining(position),
    ];

    expect(sentReport(alone)?.exception.values[0].stacktrace.frames).toEqual(frames);
    expect(sentReport(asCause)?.exception.values[1].stacktrace.frames).toEqual(frames);
    expectNothingPersonalSent();
  },
);

const IMITATION = COMPILED_STACK.frame(`${SEEDS.signInCode}:1`);

test.each([
  ['is the start of the old one', 'first', `Error: first line\n${IMITATION}`],
  ['is the end of the old one', 'line', `Error: first line\n${IMITATION}`],
  ['is the first line of the old one', 'first', `Error: first\nsecond\n${IMITATION}`],
])(
  'when the message now %s, the stack goes, because the old message could be in it',
  async (_change, message, oldHeading) => {
    const error = Object.assign(new Error(message), {
      stack: `${oldHeading}\n${COMPILED_STACK.real}`,
    });

    const eventId = sentry.captureException(error);

    await sentry.flush();

    expect(sentReport(eventId)?.exception.values).toEqual([
      { type: 'Error', value: '[removed]', mechanism: { type: 'generic', handled: true } },
    ]);

    expectNothingPersonalSent();
  },
);

test('a stack that belongs to none of the errors being reported goes', async () => {
  // Sentry reads this field in place of the stack.
  const eventId = sentry.captureException(
    Object.assign(new Error('replaced'), { stacktrace: `Error\n${IMITATION}` }),
  );

  await sentry.flush();

  expect(sentReport(eventId)?.exception.values[0]).not.toHaveProperty('stacktrace');
  expectNothingPersonalSent();
});

test('an error inside a reported object keeps its frames', async () => {
  const error = Object.assign(new RangeError('inner'), {
    stack: `RangeError: inner\n${COMPILED_STACK.real}`,
  });

  const eventId = sentry.captureException({ error });

  await sentry.flush();

  expect(sentReport(eventId)?.exception.values[0]).toMatchObject({
    type: 'RangeError',
    stacktrace: USABLE_STACK,
  });
});

test('every cause Sentry reports keeps its frames', async () => {
  const chain = [5, 4, 3, 2, 1].reduce<Error | undefined>(
    (cause, line) =>
      Object.assign(new Error('link', { cause }), {
        stack: `Error: link\n${COMPILED_STACK.frame(`1:${line}`)}`,
      }),
    undefined,
  );

  const eventId = sentry.captureException(chain);

  await sentry.flush();

  const values: { stacktrace: unknown }[] = sentReport(eventId)?.exception.values;

  expect(values.map(({ stacktrace }) => stacktrace)).toEqual(Array(5).fill(USABLE_STACK));
});

test('a scope cannot put its own values in the fields that name the version and device', async () => {
  const eventId = sentry.withScope((scope) => {
    scope.setContext('device', { model: SEEDS.name, family: SEEDS.name, simulator: SEEDED });
    scope.setContext('app', { app_version: { email: SEEDS.email }, app_build: SEEDS.signInCode });
    scope.setContext('os', { name: SEEDS.name, version: SEEDS.weight, build: SEEDS.signInCode });
    scope.setTag('event.environment', SEEDS.sessionToken);
    // Where Sentry.setRelease and setDist put their values.
    scope.setExtra('__sentry_release', SEEDS.sessionToken);
    scope.setExtra('__sentry_dist', SEEDS.signInCode);

    return sentry.captureException(new Error('too many sets'));
  });

  await sentry.flush();

  expect(sentReport(eventId)).toMatchObject({
    release: 'com.pratham124.compound@1.0.0+1',
    dist: '1',
  });

  expect(sentReport(eventId)?.contexts).toEqual(ANDROID_CONTEXTS);
  expectNothingPersonalSent();
});

const { sessionToken, signInCode } = SEEDS;

test.each([
  [
    'nativeStackAndroid',
    {
      nativeStackAndroid: [
        {
          class: sessionToken,
          file: `${sessionToken}.kt`,
          methodName: sessionToken,
          lineNumber: Number(signInCode),
        },
        // Android leaves out the file name of a native frame it has no debug information for.
        { class: sessionToken, file: null, methodName: sessionToken, lineNumber: 5 },
      ],
    },
  ],
  [
    "a cause's stackElements",
    {
      cause: {
        name: sessionToken,
        message: SEEDED,
        stackElements: [
          {
            className: sessionToken,
            fileName: `${sessionToken}.kt`,
            methodName: sessionToken,
            lineNumber: Number(signInCode),
          },
        ],
      },
    },
  ],
])(
  'an error with personal data in the native frames of %s arrives without it',
  async (_field, fields) => {
    const eventId = sentry.captureException(Object.assign(new Error('native call failed'), fields));

    await sentry.flush();

    const [error, native] = sentReport(eventId)?.exception.values ?? [];

    expect(error).toMatchObject({ type: 'Error', stacktrace: USABLE_STACK });
    expect(native.stacktrace.frames).toContainEqual({ platform: 'java', function: '?' });
    expectNothingPersonalSent();
  },
);

test('a report still says what broke, where, in which version and on what device', async () => {
  sentry.captureException(new RangeError('too many sets'));
  await sentry.flush();

  expect(sentItems()).toEqual([
    {
      type: 'event',
      body: expect.objectContaining({
        environment: 'development',
        release: 'com.pratham124.compound@1.0.0+1',
        dist: '1',
        sdk: expect.objectContaining({ settings: { infer_ip: 'never' } }),
        contexts: ANDROID_CONTEXTS,
        exception: {
          values: [
            expect.objectContaining({
              type: 'RangeError',
              stacktrace: USABLE_STACK,
            }),
          ],
        },
      }),
    },
  ]);
});

test('a report names the source map of the build it came from', async () => {
  const debugId = '01234567-89ab-cdef-0123-456789abcdef';

  // What the build puts at the top of the app's code.
  Object.assign(globalThis, { _sentryDebugIds: { [`Error\n${COMPILED_STACK.real}`]: debugId } });

  try {
    const eventId = sentry.captureException(new Error('too many reps'));

    await sentry.flush();

    expect(sentReport(eventId)?.debug_meta.images).toEqual([
      { type: 'sourcemap', code_file: 'app:///main.jsbundle', debug_id: debugId },
    ]);
  } finally {
    Reflect.deleteProperty(globalThis, '_sentryDebugIds');
  }
});

test('traces, logs and metrics are never sent, because they are usage data', async () => {
  sentry.startSpan({ name: SEEDS.exercise }, () => {});
  sentry.logger.info(SEEDED);
  sentry.metrics.count('sets', 1);
  await sentry.flush();

  expect(sentItems()).toEqual([]);
});
