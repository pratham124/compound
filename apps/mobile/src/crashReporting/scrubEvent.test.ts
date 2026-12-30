import type { StackFrame } from '@sentry/react-native';

import { scrubEvent, type ReportFacts } from './scrubEvent.ts';

const facts: ReportFacts = {
  appVersion: '1.0.0',
  osName: 'iOS',
  osVersion: '26.1.1',
  release: 'com.pratham124.compound@1.0.0+1',
  dist: '1',
  environment: 'internal',
};

const EVENT_ID = '0123456789abcdef0123456789abcdef';

const SCRIPT_ID = '01234567-89ab-cdef-0123-456789abcdef';

const BINARY_ID = '89ABCDEF-0123-4567-89AB-CDEF01234567';

function scrubFrames(frame: StackFrame) {
  const scrubbed = scrubEvent(
    {
      type: undefined,
      exception: { values: [{ type: 'Error', stacktrace: { frames: [frame] } }] },
    },
    facts,
  );

  return scrubbed.exception?.values?.[0]?.stacktrace?.frames;
}

function frameFile(filename: string) {
  return scrubFrames({ filename, colno: 1 })?.[0]?.filename;
}

// The shape the iOS SDK's device context gives a JavaScript error, which Jest has no native module to supply.
test('an event from an iPhone keeps only the stack, version and device', () => {
  const scrubbed = scrubEvent(
    {
      type: undefined,
      event_id: EVENT_ID,
      timestamp: 1,
      level: 'error',
      platform: 'javascript',
      release: 'seed',
      dist: 'seed',
      environment: 'seed',
      sdk: {
        name: 'sentry.javascript.react-native',
        version: '8.28.1',
        packages: [{ name: 'seed', version: 'seed' }],
        settings: { infer_ip: 'auto' },
      },
      message: 'seed',
      logentry: { message: 'seed', params: ['seed'] },
      logger: 'seed',
      server_name: 'seed',
      transaction: 'seed',
      modules: { seed: 'seed' },
      fingerprint: ['seed'],
      user: { id: 'seed', email: 'seed' },
      request: { url: 'seed', data: 'seed' },
      extra: { arguments: ['seed'] },
      breadcrumbs: [{ message: 'seed' }],
      tags: { 'event.origin': 'javascript', 'event.environment': 'javascript', other: 'seed' },
      contexts: {
        device: {
          name: 'seed',
          model: 'iPhone17,1',
          model_id: 'D93AP',
          family: 'iOS',
          arch: 'arm64e',
          simulator: false,
          locale: 'seed',
          boot_time: 'seed',
        },
        os: { name: 'seed', version: 'seed', build: '23B85', kernel_version: 'seed' },
        app: {
          app_version: 'seed',
          app_build: 'seed',
          in_foreground: false,
          view_names: ['seed'],
        },
        culture: { timezone: 'seed', locale: 'seed' },
        expo_constants: { session_id: 'seed' },
      },
      exception: {
        values: [
          {
            type: 'TypeError',
            value: 'seed',
            module: 'seed',
            mechanism: {
              type: 'onerror',
              handled: false,
              source: 'seed',
              data: { reason: 'seed' },
            },
            stacktrace: {
              frames: [
                {
                  filename: 'app:///main.jsbundle',
                  function: 'readSleep',
                  lineno: 1,
                  colno: 9001,
                  in_app: true,
                  abs_path: 'seed',
                  context_line: 'seed',
                  pre_context: ['seed'],
                  post_context: ['seed'],
                  vars: { sleep: 'seed' },
                  module: 'seed',
                },
              ],
            },
          },
        ],
      },
      debug_meta: {
        images: [
          { type: 'sourcemap', code_file: 'app:///main.jsbundle', debug_id: SCRIPT_ID },
          {
            type: 'macho',
            debug_id: BINARY_ID,
            image_addr: '0x1',
            image_size: 2,
            code_file: '/private/var/containers/Bundle/Application/seed/Compound.app/Compound',
          },
        ],
      },
    },
    facts,
  );

  expect(scrubbed).toEqual({
    type: undefined,
    event_id: EVENT_ID,
    timestamp: 1,
    level: 'error',
    platform: 'javascript',
    release: 'com.pratham124.compound@1.0.0+1',
    dist: '1',
    environment: 'internal',
    sdk: {
      name: 'sentry.javascript.react-native',
      version: '8.28.1',
      settings: { infer_ip: 'never' },
    },
    message: '[removed]',
    tags: { 'event.origin': 'javascript', 'event.environment': 'javascript' },
    contexts: {
      device: {
        model: 'iPhone17,1',
        model_id: 'D93AP',
        family: 'iOS',
        arch: 'arm64e',
        simulator: false,
      },
      os: { name: 'iOS', version: '26.1.1', build: '23B85' },
      app: {
        app_version: '1.0.0',
        app_build: '1',
        in_foreground: false,
      },
    },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: '[removed]',
          mechanism: { type: 'onerror', handled: false },
          stacktrace: {
            frames: [
              {
                filename: 'app:///main.jsbundle',
                function: '?',
                lineno: 1,
                colno: 9001,
                in_app: true,
              },
            ],
          },
        },
      ],
    },
    debug_meta: {
      images: [
        { type: 'sourcemap', code_file: 'app:///main.jsbundle', debug_id: SCRIPT_ID },
        {
          type: 'macho',
          debug_id: BINARY_ID,
          image_addr: '0x1',
          image_size: 2,
          code_file: 'Compound',
        },
      ],
    },
  });
});

test.each(['Seedname', '918273', 918273, { email: 'seed' }])(
  'the value %j is left out of every field an event describes itself or the phone with',
  (seed) => {
    const event = {
      event_id: seed,
      timestamp: 'seed',
      level: seed,
      platform: seed,
      sdk: { name: seed, version: seed },
      tags: { 'event.origin': seed, 'event.environment': seed },
      contexts: {
        app: { app_version: seed, app_build: seed, in_foreground: 'seed' },
        os: { name: seed, version: seed, build: seed },
        device: { model: seed, model_id: seed, family: seed, arch: seed, simulator: 'seed' },
      },
      debug_meta: {
        images: [
          { type: 'sourcemap', code_file: 'app:///main.jsbundle', debug_id: seed },
          { type: 'macho', debug_id: BINARY_ID, image_addr: seed },
          { type: seed, debug_id: SCRIPT_ID, code_file: 'app:///main.jsbundle' },
        ],
      },
    };

    // Any code can fill an event with any type, which Sentry's own type doesn't allow for.
    expect(scrubEvent(JSON.parse(JSON.stringify(event)), facts)).toEqual({
      platform: 'javascript',
      release: 'com.pratham124.compound@1.0.0+1',
      dist: '1',
      environment: 'internal',
      sdk: { settings: { infer_ip: 'never' } },
      tags: {},
      contexts: {
        app: { app_version: '1.0.0', app_build: '1' },
        os: { name: 'iOS', version: '26.1.1' },
        device: {},
      },
      debug_meta: { images: [] },
    });
  },
);

test.each([
  'app:///main.jsbundle',
  'app:///index.android.bundle',
  'app:///InternalBytecode.js',
  '[native code]',
  'native',
])('the file name %s stays as it is, because source maps are matched on it', (filename) => {
  expect(frameFile(filename)).toBe(filename);
});

test.each([
  ['C:\\Users\\pratham\\repo\\apps\\mobile\\src\\a.ts', 'app:///apps/mobile/src/a.ts'],
  [
    '/Users/pratham/repo/node_modules/.pnpm/zod@4/node_modules/zod/index.js',
    'app:///node_modules/zod/index.js',
  ],
  ['/Users/pratham/notes.ts', 'app:///unknown'],
])('the path %s loses everything outside the repo', (filename, expected) => {
  expect(frameFile(filename)).toBe(expected);
});

test('an iPhone native frame keeps the address its name is looked up from, and no name or line of its own', () => {
  expect(
    scrubFrames({
      platform: 'cocoa',
      instruction_addr: '0x1',
      in_app: true,
      function: 'seed',
      filename: '/Users/seed/ios/seed.swift',
      lineno: 918273,
      colno: 918273,
    }),
  ).toEqual([{ platform: 'cocoa', instruction_addr: '0x1', in_app: true, function: '?' }]);
});

test.each([
  ['NSInvalidArgumentException', 'NSInvalidArgumentException'],
  ['Pratham', 'Error'],
])('the exception type %s is reported as %s', (type, expected) => {
  const scrubbed = scrubEvent({ type: undefined, exception: { values: [{ type }] } }, facts);

  expect(scrubbed.exception?.values?.[0]?.type).toBe(expected);
});
