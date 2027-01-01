import type { HealthLibrary } from './healthSource.ts';

const HOUR_MS = 3_600_000;

type FakeSample = { uuid: string; start: number; end: number; value: number; source: string };

type Change = { kind: 'added'; sample: FakeSample } | { kind: 'deleted'; uuid: string };

type SampleType =
  | 'HKCategoryTypeIdentifierSleepAnalysis'
  | 'HKQuantityTypeIdentifierStepCount'
  | 'HKQuantityTypeIdentifierRestingHeartRate'
  | 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN';

export const LOCKED = 'Protected health data is inaccessible';

/** Samples are kept in beats per minute, milliseconds and counts; Apple converts to whichever unit is asked for. */
function inUnit(type: SampleType, unit: string | undefined) {
  switch (`${type} ${unit}`) {
    case 'HKQuantityTypeIdentifierRestingHeartRate count/s':
      return 1 / 60;
    case 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN s':
      return 1 / 1000;
    default:
      return 1;
  }
}

/**
 * Apple Health on one phone, behaving as #22 found: each type is a log of changes read from an anchor, deletions carry an
 * id and no date, and every read fails while the phone is locked.
 */
export function fakeAppleHealth() {
  const log = new Map<SampleType, Change[]>();
  const steps = new Map<string, { start: number; end: number; count: number }>();
  const observers = new Map<string, () => void>();
  let nextId = 1;
  let asked = false;
  let askedFor: readonly string[] = [];
  /** Survives a relaunch, as the library's own record of the types does. */
  let backgroundTypes: string[] = [];

  const phone = {
    locked: false,
    unreadable: new Set<string>(),
    sheetShown: 0,
    /** iOS refuses to watch for changes. */
    refusesObservers: false,
  };

  /** Set by `holdNextSleepRead`: called with a finished read, which waits for what it returns. */
  let holdSleep: (() => Promise<void>) | null = null;

  function changes(type: SampleType) {
    const existing = log.get(type) ?? [];

    log.set(type, existing);

    return existing;
  }

  function checkReadable(type: string) {
    if (phone.locked || phone.unreadable.has(type)) {
      throw new Error(LOCKED);
    }
  }

  function newId() {
    nextId += 1;

    return `0000000A-0000-4000-8000-${String(nextId).padStart(12, '0')}`;
  }

  /** Without `strictStartDate`, Apple also returns samples that began earlier and reach the start date. */
  function inRange(
    { start, end }: FakeSample,
    { startDate, strictStartDate }: { startDate: Date; strictStartDate: boolean },
  ) {
    return (strictStartDate ? start : end) >= startDate.getTime();
  }

  async function page(
    type: SampleType,
    {
      limit,
      anchor,
      filter,
      unit,
    }: Parameters<HealthLibrary['queryCategorySamplesWithAnchor']>[1] & { unit?: string },
  ) {
    checkReadable(type);

    const all = changes(type);
    const samples: FakeSample[] = [];
    const deletedSamples: { uuid: string }[] = [];
    let position = Number(anchor ?? 0);

    for (; position < all.length && samples.length + deletedSamples.length < limit; position += 1) {
      const change = all[position];

      if (change?.kind === 'deleted') {
        deletedSamples.push({ uuid: change.uuid });
      } else if (change !== undefined && inRange(change.sample, filter.date)) {
        samples.push(change.sample);
      }
    }

    if (type === 'HKCategoryTypeIdentifierSleepAnalysis' && holdSleep !== null) {
      const hold = holdSleep;

      holdSleep = null;
      await hold();
    }

    return {
      samples: samples.map(({ uuid, start, end, value, source }) => ({
        uuid,
        startDate: new Date(start),
        endDate: new Date(end),
        value,
        quantity: value * inUnit(type, unit),
        sourceRevision: { source: { name: "Ada's Apple Watch", bundleIdentifier: source } },
      })),
      deletedSamples,
      newAnchor: String(position),
    };
  }

  const library: HealthLibrary = {
    queryCategorySamplesWithAnchor: page,
    queryQuantitySamplesWithAnchor: page,
    queryStatisticsCollectionForQuantity: async (
      type,
      _statistics,
      _anchorDate,
      _hour,
      options,
    ) => {
      checkReadable(type);

      const hours = new Map<number, number>();

      for (const { start, end, count } of steps.values()) {
        if (start < options.filter.date.startDate.getTime()) {
          continue;
        }

        // Like Apple's own statistics, a sample across several hours is shared between them by time.
        for (let hour = start - (start % HOUR_MS); hour === start || hour < end; hour += HOUR_MS) {
          const inHour = Math.min(end, hour + HOUR_MS) - Math.max(start, hour);
          const share = end === start ? count : (count * inHour) / (end - start);

          hours.set(hour, (hours.get(hour) ?? 0) + share);
        }
      }

      return Array.from(hours, ([hour, quantity]) => ({
        startDate: new Date(hour),
        sumQuantity: { quantity },
      }));
    },
    getRequestStatusForAuthorization: async () => (asked ? 2 : 1),
    requestAuthorization: async ({ toRead }) => {
      asked = true;
      askedFor = toRead;
      phone.sheetShown += 1;

      return true;
    },
    configureBackgroundTypes: async (types) => {
      if (phone.refusesObservers) {
        throw new Error('Background delivery is not available');
      }

      backgroundTypes = types;
      observers.clear();

      return true;
    },
    subscribeToChanges: (type, onChange) => {
      observers.set(type, onChange);

      return { remove: () => observers.delete(type) };
    },
  };

  return {
    library,
    phone,
    backgroundTypes: () => backgroundTypes,
    /** The types the running app listens to. */
    watchedTypes: () => [...observers.keys()],
    /** iOS has something to ask again, as when an update reads a new type. */
    needsAsking: () => {
      asked = false;
    },
    /** The types on Apple's permission sheet when it was last shown. */
    askedFor: () => askedFor,
    add(type: SampleType, sample: Partial<Omit<FakeSample, 'uuid'>> & { start: number }) {
      const uuid = newId();

      changes(type).push({
        kind: 'added',
        sample: { end: sample.start, value: 1, source: 'com.apple.health', ...sample, uuid },
      });

      return uuid.toLowerCase();
    },
    remove(type: SampleType, uuid: string) {
      changes(type).push({ kind: 'deleted', uuid: uuid.toUpperCase() });
    },
    walk(start: number, count: number, end = start) {
      const id = newId();

      steps.set(id, { start, end, count });
      changes('HKQuantityTypeIdentifierStepCount').push({
        kind: 'added',
        sample: { uuid: id, start, end, value: count, source: 'com.apple.health' },
      });

      return id;
    },
    forgetWalk(id: string) {
      steps.delete(id);
      changes('HKQuantityTypeIdentifierStepCount').push({ kind: 'deleted', uuid: id });
    },
    /** Permission turned off: the steps vanish, and nothing says they were deleted. */
    turnOffSteps: () => steps.clear(),
    /** The person shares only what is recorded from `from` on. Nothing says the earlier steps were deleted. */
    shareStepsFrom(from: number) {
      for (const [id, { start }] of steps) {
        if (start < from) {
          steps.delete(id);
        }
      }
    },
    /** Stops the next sleep read once it has its answer. `reached` resolves then, and `release` lets it go on. */
    holdNextSleepRead() {
      let release = () => {};

      const reached = new Promise<void>((arrived) => {
        holdSleep = () =>
          new Promise((resume) => {
            release = resume;
            arrived();
          });
      });

      return { reached, release: () => release() };
    },
    /** iOS tells the app one type changed. */
    announce: (type: string) => observers.get(type)?.(),
    /** The app's process ends, taking its JavaScript subscriptions with it. */
    quitApp: () => observers.clear(),
  };
}
