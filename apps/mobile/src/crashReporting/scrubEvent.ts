import type { ErrorEvent, Event, Exception, StackFrame } from '@sentry/react-native';
import { z } from 'zod';

import type { BuildKind } from './sentryInfoPlist.ts';

export type DeviceFacts = {
  appVersion: string;
  osName: string;
  osVersion: string;
  /** Left out on an iPhone, where only the native SDK knows it. */
  model?: string;
};

/** What the build and the phone say about themselves. They go in every report, whatever the event says. */
export type ReportFacts = DeviceFacts & { release: string; dist: string; environment: BuildKind };

type DebugImage = NonNullable<NonNullable<ErrorEvent['debug_meta']>['images']>[number];

const REMOVED = '[removed]';

const SOURCE_MAPPED_FILES = new Set([
  'app:///main.jsbundle',
  'app:///index.android.bundle',
  'app:///InternalBytecode.js',
  '[native code]',
  'native',
]);

const REPO_PATH = /^(?:.*\/)?((?:apps|packages|node_modules)\/.*)$/;

/** Named one by one, because any code can put its own text in an error's name. */
const KNOWN_TYPES = new Set([
  'Error',
  'AggregateError',
  'EvalError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'TypeError',
  'URIError',
  'AbortError',
  'TimeoutError',
  'BetterFetchError',
  'CodedError',
  'ZodError',
  'NSGenericException',
  'NSInternalInconsistencyException',
  'NSInvalidArgumentException',
  'NSRangeException',
]);

function text(pattern: RegExp) {
  return z.string().regex(pattern).optional().catch(undefined);
}

const flag = z.boolean().optional().catch(undefined);

/**
 * The values each field may hold, not only the fields, because any code can set these with its own text or numbers.
 * A value that doesn't fit is left out.
 */
const DescribedByEvent = z.object({
  event_id: text(/^[\da-f]{32}$/),
  timestamp: z.number().optional().catch(undefined),
  level: z.enum(['fatal', 'error', 'warning', 'log', 'info', 'debug']).optional().catch(undefined),
  sdk: z
    .object({ name: text(/^sentry\.javascript\.react-native$/), version: text(/^\d+\.\d+\.\d+$/) })
    .catch({}),
  tags: z
    .object({
      'event.origin': text(/^javascript$/),
      'event.environment': text(/^javascript$/),
    })
    .catch({}),
  contexts: z
    .object({
      app: z.object({ in_foreground: flag }).catch({}),
      os: z.object({ build: text(/^\d{2}[A-Z]\d{1,5}[a-z]?$/) }).catch({}),
      device: z
        .object({
          model: text(/^(?:iPhone|iPad)\d{1,2},\d{1,2}$/),
          model_id: text(/^(?:simulator|[A-Z]\d{1,3}[a-z]{0,2}AP)$/),
          family: text(/^(?:iOS|iPadOS)$/),
          arch: text(/^(?:arm64e?|x86_64)$/),
          simulator: flag,
        })
        .catch({}),
    })
    .catch({ app: {}, os: {}, device: {} }),
});

const DebugId = z.string().regex(/^[\da-f-]{32,45}$/i);

const KnownImage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sourcemap'), debug_id: DebugId, code_file: z.string() }),
  z.object({
    type: z.literal('macho'),
    debug_id: DebugId,
    image_addr: z.string().regex(/^0x[\da-f]+$/i),
    image_size: z.number().optional(),
    image_vmaddr: text(/^0x[\da-f]+$/i),
    code_file: z.string().optional(),
  }),
]);

function isSet<Value>(value: Value): value is Exclude<Value, undefined> {
  return value !== undefined;
}

/** Copies only the named fields that are set, so a field a later SDK adds is left out until someone allows it. */
function pick<Source extends object, Key extends keyof Source>(
  source: Source,
  keys: readonly Key[],
) {
  const picked: { [Name in Key]?: Exclude<Source[Name], undefined> } = {};

  for (const key of keys) {
    const value = source[key];

    if (isSet(value)) {
      picked[key] = value;
    }
  }

  return picked;
}

function lastPathPart(path: string) {
  return path.slice(path.lastIndexOf('/') + 1);
}

function scrubFileName(filename: string | undefined) {
  if (!filename || SOURCE_MAPPED_FILES.has(filename)) {
    return filename;
  }

  return `app:///${REPO_PATH.exec(filename.replaceAll('\\', '/'))?.[1] ?? 'unknown'}`;
}

/**
 * Source maps and dSYMs give frames their names back. A native frame here loses its file and line too, because Sentry
 * copies them from fields any code can set on an error. Swift keeps them, because there they come from the binary.
 */
function scrubFrame(frame: StackFrame): StackFrame {
  const scrubbed: StackFrame = pick(frame, ['platform', 'in_app', 'instruction_addr', 'addr_mode']);

  if (frame.function !== undefined) {
    scrubbed.function = '?';
  }

  if (frame.platform !== undefined && frame.platform !== 'javascript') {
    return scrubbed;
  }

  Object.assign(scrubbed, pick(frame, ['lineno', 'colno']));

  const filename = scrubFileName(frame.filename);

  if (filename !== undefined) {
    scrubbed.filename = filename;
  }

  return scrubbed;
}

function scrubException({ type = '', mechanism, stacktrace }: Exception): Exception {
  const scrubbed: Exception = { type: KNOWN_TYPES.has(type) ? type : 'Error', value: REMOVED };

  if (mechanism !== undefined) {
    scrubbed.mechanism = { type: mechanism.type, ...pick(mechanism, ['handled']) };
  }

  if (stacktrace?.frames !== undefined) {
    scrubbed.stacktrace = { frames: stacktrace.frames.map(scrubFrame) };
  }

  return scrubbed;
}

function scrubImage(image: DebugImage): DebugImage[] {
  const { data } = KnownImage.safeParse(image);

  switch (data?.type) {
    case undefined:
      return [];
    case 'sourcemap':
      return [{ ...data, code_file: scrubFileName(data.code_file) ?? 'unknown' }];
    case 'macho': {
      const scrubbed: DebugImage = {
        type: data.type,
        debug_id: data.debug_id,
        image_addr: data.image_addr,
        ...pick(data, ['image_size', 'image_vmaddr']),
      };

      if (data.code_file !== undefined) {
        scrubbed.code_file = lastPathPart(data.code_file);
      }

      return [scrubbed];
    }

    default: {
      const _exhaustive: never = data;

      return _exhaustive;
    }
  }
}

/**
 * Rebuilds an error report from the fields that can't hold personal data. Messages always go, because errors quote
 * the value that broke them. `CompoundCrashReporting.swift` applies the same rules to native crashes, which never
 * reach JavaScript, so change both together.
 */
export function scrubEvent(event: Event, facts: ReportFacts): ErrorEvent {
  const described = DescribedByEvent.parse(event);
  const { app, os, device } = described.contexts;

  const scrubbed: ErrorEvent = {
    type: undefined,
    ...pick(described, ['event_id', 'timestamp', 'level']),
    platform: 'javascript',
    release: facts.release,
    dist: facts.dist,
    environment: facts.environment,
    // Tells Sentry's servers not to work out who sent it from the IP address.
    sdk: { ...pick(described.sdk, ['name', 'version']), settings: { infer_ip: 'never' } },
    tags: pick(described.tags, ['event.origin', 'event.environment']),
    contexts: {
      app: {
        app_version: facts.appVersion,
        app_build: facts.dist,
        ...pick(app, ['in_foreground']),
      },
      os: { name: facts.osName, version: facts.osVersion, ...pick(os, ['build']) },
      device: {
        ...pick(device, ['model', 'model_id', 'family', 'arch', 'simulator']),
        ...pick(facts, ['model']),
      },
    },
  };

  if (event.message !== undefined) {
    scrubbed.message = REMOVED;
  }

  if (event.exception?.values !== undefined) {
    scrubbed.exception = { values: event.exception.values.map(scrubException) };
  }

  if (event.debug_meta?.images !== undefined) {
    scrubbed.debug_meta = { images: event.debug_meta.images.flatMap(scrubImage) };
  }

  return scrubbed;
}
