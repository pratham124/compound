import {
  HealthSampleId,
  HourlySteps,
  MeasuredSample,
  SleepSample,
  StepDay,
  UtcDay,
  utcDayOf,
  type HealthSampleType,
  type SleepStage,
} from '@compound/contracts';

const TYPE_IDENTIFIERS = [
  'HKCategoryTypeIdentifierSleepAnalysis',
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierRestingHeartRate',
  'HKQuantityTypeIdentifierHeartRateVariabilitySDNN',
] as const;

type TypeIdentifier = (typeof TYPE_IDENTIFIERS)[number];

const MEASURED = {
  resting_heart_rate: {
    identifier: 'HKQuantityTypeIdentifierRestingHeartRate',
    unit: 'count/min',
  },
  hrv: { identifier: 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN', unit: 'ms' },
} as const;

/** Apple's `HKCategoryValueSleepAnalysis`, in order from 0. */
const SLEEP_STAGES: readonly SleepStage[] = ['in_bed', 'asleep', 'awake', 'core', 'deep', 'rem'];

/** Apple's `HKUpdateFrequency.immediate`. iOS still holds step changes to about once an hour. */
const IMMEDIATE = 1;

/** Apple's `HKAuthorizationRequestStatus.unnecessary`: the permission sheet has been answered and won't show again. */
const ALREADY_ASKED = 2;

const HOUR_MS = 3_600_000;

export const DAY_MS = 24 * HOUR_MS;

type HealthKitSample = {
  readonly uuid: string;
  readonly startDate: Date;
  readonly endDate: Date;
  readonly sourceRevision: { readonly source: { readonly bundleIdentifier: string } };
};

type HealthKitPage<Sample> = {
  readonly samples: readonly Sample[];
  readonly deletedSamples: readonly { readonly uuid: string }[];
  readonly newAnchor: string;
};

type DateFilter = { date: { startDate: Date; strictStartDate: boolean } };

type AnchoredOptions = { limit: number; anchor?: string; filter: DateFilter };

/** The part of `@kingstinct/react-native-healthkit` Compound uses, so a test can stand in for it. */
export type HealthLibrary = {
  queryCategorySamplesWithAnchor: (
    identifier: 'HKCategoryTypeIdentifierSleepAnalysis',
    options: AnchoredOptions,
  ) => Promise<HealthKitPage<HealthKitSample & { readonly value: number }>>;
  queryQuantitySamplesWithAnchor: (
    identifier:
      (typeof MEASURED)[keyof typeof MEASURED]['identifier'] | 'HKQuantityTypeIdentifierStepCount',
    options: AnchoredOptions & { unit: string },
  ) => Promise<HealthKitPage<HealthKitSample & { readonly quantity: number }>>;
  queryStatisticsCollectionForQuantity: (
    identifier: 'HKQuantityTypeIdentifierStepCount',
    statistics: readonly 'cumulativeSum'[],
    anchorDate: Date,
    interval: { hour: number },
    options: { filter: DateFilter; unit: 'count' },
  ) => Promise<
    readonly { readonly startDate?: Date; readonly sumQuantity?: { readonly quantity: number } }[]
  >;
  getRequestStatusForAuthorization: (types: {
    toRead: readonly TypeIdentifier[];
  }) => Promise<number>;
  requestAuthorization: (types: { toRead: readonly TypeIdentifier[] }) => Promise<boolean>;
  configureBackgroundTypes: (types: string[], frequency: number) => Promise<boolean>;
  subscribeToChanges: (type: TypeIdentifier, onChange: () => void) => { remove: () => void };
};

export type SampleChangesPage<Sample> = {
  read: { samples: Sample[]; deleted: HealthSampleId[] };
  anchor: string;
  more: boolean;
};

/** A step sample, as the UTC days it covers. */
export type StepSampleDays = { id: HealthSampleId; firstDay: UtcDay; lastDay: UtcDay };

/** Days whose steps the server would refuse, such as an impossible count, are named in `unreadable` and left out of `days`. */
export type StepsRead = { days: StepDay[]; unreadable: UtcDay[] };

type PageRequest = { anchor: string | null; from: number; limit: number };

function anchoredOptions({ anchor, from, limit }: PageRequest): AnchoredOptions {
  const options = {
    limit,
    filter: { date: { startDate: new Date(from), strictStartDate: true } },
  };

  return anchor === null ? options : { ...options, anchor };
}

function commonFields({ uuid, startDate, endDate, sourceRevision }: HealthKitSample) {
  return {
    id: uuid,
    start: startDate.getTime(),
    end: endDate.getTime(),
    source: sourceRevision.source.bundleIdentifier,
  };
}

function toPage<Raw, Sample>(
  { samples, deletedSamples, newAnchor }: HealthKitPage<Raw>,
  { limit }: PageRequest,
  parse: (raw: Raw) => { success: true; data: Sample } | { success: false },
): SampleChangesPage<Sample> {
  return {
    read: {
      // A sample the server would refuse, such as a sleep stage Apple adds later, is left out rather than holding up the rest.
      samples: samples.flatMap((raw) => {
        const parsed = parse(raw);

        return parsed.success ? [parsed.data] : [];
      }),
      deleted: deletedSamples.map(({ uuid }) => HealthSampleId.parse(uuid)),
    },
    anchor: newAnchor,
    more: samples.length + deletedSamples.length >= limit,
  };
}

/** Reads Apple Health in Compound's own terms. Every read rejects when Apple Health can't be read, as on a locked phone. */
export function createHealthSource(library: HealthLibrary) {
  return {
    async readSleep(request: PageRequest) {
      const page = await library.queryCategorySamplesWithAnchor(
        'HKCategoryTypeIdentifierSleepAnalysis',
        anchoredOptions(request),
      );

      return toPage(page, request, (raw) =>
        SleepSample.safeParse({ ...commonFields(raw), stage: SLEEP_STAGES[raw.value] }),
      );
    },

    async readMeasured(type: Exclude<HealthSampleType, 'sleep'>, request: PageRequest) {
      const { identifier, unit } = MEASURED[type];

      const page = await library.queryQuantitySamplesWithAnchor(identifier, {
        ...anchoredOptions(request),
        unit,
      });

      return toPage(page, request, (raw) =>
        MeasuredSample.safeParse({ ...commonFields(raw), value: raw.quantity }),
      );
    },

    /**
     * What changed in the recorded steps since the anchor: which UTC days from `from` (the start of one) each new sample
     * covers, and the ids of deleted ones. Apple Health reports a deletion with no date.
     *
     * Samples that only overlap the range are read too, because `readSteps` counts a walk that began the evening before.
     */
    async readStepChanges(request: PageRequest) {
      const { samples, deletedSamples, newAnchor } = await library.queryQuantitySamplesWithAnchor(
        'HKQuantityTypeIdentifierStepCount',
        {
          ...anchoredOptions(request),
          filter: { date: { startDate: new Date(request.from), strictStartDate: false } },
          unit: 'count',
        },
      );

      return {
        added: samples.flatMap(({ uuid, startDate, endDate }): StepSampleDays[] => {
          const start = startDate.getTime();
          // A sample that ends on the stroke of midnight has no steps in the day that begins then.
          const last = Math.max(start, endDate.getTime() - 1);

          return last < request.from
            ? []
            : [
                {
                  id: HealthSampleId.parse(uuid),
                  firstDay: utcDayOf(Math.max(start, request.from)),
                  lastDay: utcDayOf(last),
                },
              ];
        }),
        deleted: deletedSamples.map(({ uuid }) => HealthSampleId.parse(uuid)),
        anchor: newAnchor,
        more: samples.length + deletedSamples.length >= request.limit,
      };
    },

    /**
     * Every UTC day from `from` (the start of one) that has steps, with each hour's total. Apple Health counts steps
     * recorded by both a watch and the phone once, which adding up the samples would not.
     *
     * Only samples that start inside the range are counted, so it begins a day early. Otherwise a walk across midnight
     * would be missing from hour 0. The extra day is dropped, because it may lack such a walk of its own.
     */
    async readSteps(from: number): Promise<StepsRead> {
      const startDate = new Date(from - DAY_MS);

      const hours = await library.queryStatisticsCollectionForQuantity(
        'HKQuantityTypeIdentifierStepCount',
        ['cumulativeSum'],
        startDate,
        { hour: 1 },
        { filter: { date: { startDate, strictStartDate: true } }, unit: 'count' },
      );

      const days = new Map<UtcDay, HourlySteps>();

      for (const { startDate: hourStart, sumQuantity } of hours) {
        const count = Math.round(sumQuantity?.quantity ?? 0);
        const start = hourStart?.getTime() ?? 0;

        if (start < from || count === 0) {
          continue;
        }

        const day = days.get(utcDayOf(start)) ?? {};

        day[String(Math.floor(start / HOUR_MS) % 24)] = count;
        days.set(utcDayOf(start), day);
      }

      const read: StepsRead = { days: [], unreadable: [] };

      for (const [utcDay, hoursOfDay] of days) {
        const day = StepDay.safeParse({ utcDay, hours: hoursOfDay });

        if (day.success) {
          read.days.push(day.data);
        } else {
          read.unreadable.push(utcDay);
        }
      }

      return read;
    },

    /** Shows Apple's permission sheet if iOS will show it. It never says what the person chose; iOS doesn't tell apps. */
    async requestAccess(): Promise<'asked' | 'already-asked'> {
      const types = { toRead: TYPE_IDENTIFIERS };

      if ((await library.getRequestStatusForAuthorization(types)) === ALREADY_ASKED) {
        return 'already-asked';
      }

      await library.requestAuthorization(types);

      return 'asked';
    },

    /**
     * Calls `onChange` whenever one of the types changes, including when a change wakes the app in the background. The
     * library remembers the types and registers Apple's observer queries natively at every later launch, before any
     * JavaScript runs. It also calls Apple's completion handler itself, as soon as the change arrives, whatever
     * `onChange` does. Configuring drops earlier subscriptions, so subscribing comes second. Returns its unsubscribe.
     */
    async observe(onChange: () => void) {
      await library.configureBackgroundTypes([...TYPE_IDENTIFIERS], IMMEDIATE);

      const subscriptions = TYPE_IDENTIFIERS.map((type) =>
        library.subscribeToChanges(type, onChange),
      );

      return () => {
        for (const subscription of subscriptions) {
          subscription.remove();
        }
      };
    },
  };
}

export type HealthSource = ReturnType<typeof createHealthSource>;
