import * as Sentry from '@sentry/react-native';
import type { Event, ReactNativeOptions } from '@sentry/react-native';
import { z } from 'zod';

import type { CrashReporting } from './resolveCrashReporting.ts';
import { scrubEvent, type DeviceFacts, type ReportFacts } from './scrubEvent.ts';

export type CrashReportingOptions = {
  reporting: CrashReporting;
  facts: DeviceFacts;
  /** Where reports go instead of Sentry, for tests. */
  transport?: NonNullable<ReactNativeOptions['transport']>;
};

// By name, so an integration a later SDK turns on by default stays off until someone checks what it collects.
const ALLOWED_INTEGRATIONS = new Set([
  'ReactNativeErrorHandlers',
  'NativeLinkedErrors',
  'InboundFilters',
  'FunctionToString',
  'Dedupe',
  'Release',
  'EventOrigin',
  'SdkInfo',
  'RewriteFrames',
  'DebugMeta',
  'DeviceContext',
]);

type Integration = Extract<ReactNativeOptions['integrations'], unknown[]>[number];

type Transport = ReturnType<NonNullable<ReactNativeOptions['transport']>>;

type Envelope = Parameters<Transport['send']>[0];

type EnvelopeItem = Envelope[1][number];

function isEventItem(item: EnvelopeItem): item is EnvelopeItem & [{ type: 'event' }, Event] {
  return item[0].type === 'event';
}

/** The scrubbed error report in an envelope and nothing else from it, or null when there's none to send. */
function scrubEnvelope([, items]: Envelope, facts: ReportFacts): Envelope | null {
  const item = [...items].find(isEventItem);

  if (item === undefined) {
    return null;
  }

  try {
    const event = scrubEvent(item[1], facts);

    return [
      { event_id: event.event_id ?? '', sent_at: new Date().toISOString() },
      [[{ type: 'event' }, event]],
    ];
  } catch {
    return null;
  }
}

/**
 * Scrubs where reports leave the app, because Sentry skips `beforeSend` when it reports a failure of its own, and
 * puts everything on the scope back into that report.
 */
function scrubBeforeSending(transport: Transport, facts: ReportFacts) {
  const send = transport.send.bind(transport);

  transport.send = (envelope) => {
    const scrubbed = scrubEnvelope(envelope, facts);

    return scrubbed === null ? Promise.resolve({}) : send(scrubbed);
  };
}

const StackedError = z.object({
  stack: z.string(),
  name: z.string().optional().catch(undefined),
  message: z.string().optional().catch(undefined),
  cause: z.unknown().optional(),
});

type StackedError = z.infer<typeof StackedError>;

const FieldsOfObject = z.record(z.string(), z.unknown());

/** The error this stack belongs to: one of those reported, one in a reported object's fields, or a cause of either. */
function findError(stack: string, reported: readonly unknown[]): StackedError | undefined {
  const pending = new Set(reported);

  for (const value of pending) {
    const { data: error } = StackedError.safeParse(value);

    if (error?.stack === stack) {
      return error;
    }

    for (const next of error
      ? [error.cause]
      : Object.values(FieldsOfObject.safeParse(value).data ?? {})) {
      pending.add(next);
    }
  }

  return undefined;
}

/**
 * The frames in a stack, without the error's message above them. Any line of a message can look exactly like a frame,
 * so when the message can't be told apart from the frames, all of them go.
 */
function framesOnly(stack: string, { name = 'Error', message = '' }: Partial<StackedError> = {}) {
  if (message !== '') {
    for (const heading of [`${name}: ${message}`, message]) {
      const start = stack.indexOf(heading);

      if (start !== -1) {
        return stack.slice(start + heading.length);
      }
    }
  }

  return /^\w*\n/.test(stack) ? stack : '';
}

/**
 * Keeps error messages out of the stack frames Sentry reads. Its parser is only given the stack, so this notes the
 * errors being reported just before each of the two times Sentry parses: the error itself, then its causes. It has to
 * come before the integration that reads the causes.
 */
function framesOnlyIntegration(): Integration {
  let reported: readonly unknown[] = [];

  return {
    name: 'FramesOnly',
    setup: (client) => {
      const options = client.getOptions();
      const { stackParser } = options;
      const eventFromException = client.eventFromException.bind(client);
      const eventFromMessage = client.eventFromMessage.bind(client);

      options.stackParser = (stack, _skipFirstLines, framesToPop) => {
        const frames = framesOnly(stack, findError(stack, reported))
          .split('\n')
          .filter((line) => line.startsWith('    at '));

        return stackParser(frames.join('\n'), 0, framesToPop);
      };

      client.eventFromException = (exception, hint) => {
        reported = [exception, hint?.syntheticException];

        return eventFromException(exception, hint);
      };

      client.eventFromMessage = (message, level, hint) => {
        reported = [hint?.syntheticException];

        return eventFromMessage(message, level, hint);
      };
    },
    preprocessEvent: (_event, hint) => {
      reported = [hint?.originalException];
    },
  };
}

export function startCrashReporting({ reporting, facts, transport }: CrashReportingOptions) {
  if (reporting.kind === 'off') {
    return;
  }

  const options: ReactNativeOptions = {
    dsn: reporting.dsn,
    environment: reporting.environment,
    release: reporting.release,
    dist: reporting.dist,
    enableNative: reporting.via === 'native',
    // CompoundCrashReporting.swift already started it. Starting it again here would drop the native scrubbing.
    autoInitializeNativeSdk: false,
    enableNativeNagger: false,
    sendDefaultPii: false,
    maxBreadcrumbs: 0,
    beforeBreadcrumb: () => null,
    attachScreenshot: false,
    attachViewHierarchy: false,
    // Session replay stays off by leaving its options out: setting them, even to 0, loads the replay integration.
    enableCaptureFailedRequests: false,
    enableLogs: false,
    enableAutoSessionTracking: false,
    enableWatchdogTerminationTracking: false,
    enableAutoPerformanceTracing: false,
    enableAppHangTracking: false,
    sendClientReports: false,
    integrations: (defaults) => [
      framesOnlyIntegration(),
      ...defaults.filter(({ name }) => ALLOWED_INTEGRATIONS.has(name)),
    ],
  };

  if (transport !== undefined) {
    options.transport = transport;
  }

  Sentry.init(options);

  const sentTo = Sentry.getClient()?.getTransport();

  if (sentTo !== undefined) {
    const { release, dist, environment } = reporting;

    scrubBeforeSending(sentTo, { ...facts, release, dist, environment });
  }
}
