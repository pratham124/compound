import type { Exercise } from '@compound/contracts';

import { bundledCatalogue, type Catalogue } from '../exercises/catalogue.ts';
import {
  POUNDS_PER_KG,
  setWeight,
  weightIn,
  type WeightUnit,
  type Workout,
  type WorkoutSetId,
} from './workout.ts';

/** Weight records cover rep counts 1 to this (PRD section 3). */
export const MAX_RECORD_REPS = 12;

const WHOLE_NUMBER = /^\d+$/;

/** One ticked set from a finished workout, as the records read it. */
export type RecordSet = {
  exerciseId: Exercise['id'];
  weight: string;
  reps: string;
  unit: WeightUnit;
  finishedAt: number;
};

/** The heaviest set at one rep count. `weight` and `unit` are as typed; `kg` is what records compare. */
export type WeightRecord = {
  kind: 'weight';
  reps: number;
  weight: string;
  unit: WeightUnit;
  kg: number;
  finishedAt: number;
};

/** The most reps in one set with no added weight, on a body-only exercise. */
export type RepsRecord = { kind: 'reps'; reps: number; finishedAt: number };

export type WeightRecords = { byReps: ReadonlyMap<number, WeightRecord>; heaviest: WeightRecord };

/** One exercise's PRs: weight records, a most-reps record, or both. An exercise with neither has no entry. */
export type ExerciseRecords =
  | { kind: 'weight'; weights: WeightRecords; latest: number }
  | { kind: 'reps'; mostReps: RepsRecord; latest: number }
  | { kind: 'both'; weights: WeightRecords; mostReps: RepsRecord; latest: number };

export type PersonalRecords = ReadonlyMap<Exercise['id'], ExerciseRecords>;

export const noPersonalRecords: PersonalRecords = new Map();

export function weightsOf(records: ExerciseRecords | undefined): WeightRecords | null {
  return records === undefined || records.kind === 'reps' ? null : records.weights;
}

export function mostRepsOf(records: ExerciseRecords | undefined): RepsRecord | null {
  return records === undefined || records.kind === 'weight' ? null : records.mostReps;
}

function kilograms(weight: number, unit: WeightUnit) {
  return unit === 'kg' ? weight : weight / POUNDS_PER_KG;
}

/**
 * The set as a record candidate: a weight record for a weighted set of 1 to 12 reps, a reps record for a set with no
 * weight (blank or 0) on a body-only exercise, or null. On other exercises a blank weight usually means it wasn't filled in.
 */
function recordCandidate(set: RecordSet, catalogue: Catalogue): WeightRecord | RepsRecord | null {
  const reps = WHOLE_NUMBER.test(set.reps) ? Number(set.reps) : 0;
  const noWeight = set.weight.trim() === '' || setWeight(set) === 0;

  if (reps < 1) {
    return null;
  }

  if (noWeight) {
    return catalogue.isBodyOnly(set.exerciseId)
      ? { kind: 'reps', reps, finishedAt: set.finishedAt }
      : null;
  }

  const weight = setWeight(set);

  if (weight === null || reps > MAX_RECORD_REPS) {
    return null;
  }

  return {
    kind: 'weight',
    reps,
    weight: set.weight,
    unit: set.unit,
    kg: kilograms(weight, set.unit),
    finishedAt: set.finishedAt,
  };
}

/** Whether `candidate` takes the rep count from `current`. An equal lift keeps the older record. */
function beats(candidate: WeightRecord, current: WeightRecord | undefined) {
  return (
    current === undefined ||
    candidate.kg > current.kg ||
    (candidate.kg === current.kg && candidate.finishedAt < current.finishedAt)
  );
}

function heavier(a: WeightRecord, b: WeightRecord) {
  return a.kg > b.kg || (a.kg === b.kg && a.reps > b.reps) ? a : b;
}

/** An equal number of reps keeps the older record. */
function moreReps(candidate: RepsRecord, current: RepsRecord | undefined) {
  return (
    current === undefined ||
    candidate.reps > current.reps ||
    (candidate.reps === current.reps && candidate.finishedAt < current.finishedAt)
  );
}

function weightRecords(byReps: ReadonlyMap<number, WeightRecord>): WeightRecords | null {
  const [first, ...rest] = [...byReps.values()].sort((a, b) => a.reps - b.reps);

  if (first === undefined) {
    return null;
  }

  const all = [first, ...rest];

  return {
    byReps: new Map(all.map((record) => [record.reps, record])),
    heaviest: all.reduce(heavier),
  };
}

function exerciseRecords(
  weights: WeightRecords | null,
  mostReps: RepsRecord | undefined,
): ExerciseRecords | null {
  const weightDates =
    weights === null ? [] : [...weights.byReps.values()].map((record) => record.finishedAt);

  const latest = Math.max(...weightDates, mostReps?.finishedAt ?? -Infinity);

  if (weights !== null && mostReps !== undefined) {
    return { kind: 'both', weights, mostReps, latest };
  }

  if (weights !== null) {
    return { kind: 'weight', weights, latest };
  }

  return mostReps === undefined ? null : { kind: 'reps', mostReps, latest };
}

/** Each exercise's heaviest weight at each rep count from 1 to 12, and on body-only exercises its most reps with no added weight. */
export function personalRecords(
  sets: Iterable<RecordSet>,
  catalogue = bundledCatalogue,
): PersonalRecords {
  const byExercise = new Map<
    Exercise['id'],
    { byReps: Map<number, WeightRecord>; mostReps: RepsRecord | undefined }
  >();

  for (const set of sets) {
    const candidate = recordCandidate(set, catalogue);

    if (candidate === null) {
      continue;
    }

    const recordsSoFar = byExercise.get(set.exerciseId) ?? {
      byReps: new Map(),
      mostReps: undefined,
    };

    switch (candidate.kind) {
      case 'weight':
        if (beats(candidate, recordsSoFar.byReps.get(candidate.reps))) {
          recordsSoFar.byReps.set(candidate.reps, candidate);
        }

        break;
      case 'reps':
        if (moreReps(candidate, recordsSoFar.mostReps)) {
          recordsSoFar.mostReps = candidate;
        }

        break;
      default: {
        const _exhaustive: never = candidate;
        void _exhaustive;
      }
    }

    byExercise.set(set.exerciseId, recordsSoFar);
  }

  const records = new Map<Exercise['id'], ExerciseRecords>();

  for (const [exerciseId, recordsSoFar] of byExercise) {
    const exercise = exerciseRecords(weightRecords(recordsSoFar.byReps), recordsSoFar.mostReps);

    if (exercise !== null) {
      records.set(exerciseId, exercise);
    }
  }

  return records;
}

/** In kg: the record at each rep count, and the heaviest weight with the most reps lifted at it. */
type WeightBaseline = { byReps: Map<number, number>; heaviestKg: number; repsAtHeaviest: number };

type Baseline = { weights: WeightBaseline | null; mostReps: number | null };

export type BestSets = {
  /** Ticked sets that beat a PR: Best yet. */
  ticked: ReadonlySet<WorkoutSetId>;
  /** Unticked sets that would beat a PR once ticked, so the tick can feel different. */
  unticked: ReadonlySet<WorkoutSetId>;
};

function baselineOf(finishedRecords: ExerciseRecords): Baseline {
  const weights = weightsOf(finishedRecords);

  return {
    weights:
      weights === null
        ? null
        : {
            byReps: new Map([...weights.byReps].map(([reps, record]) => [reps, record.kg])),
            heaviestKg: weights.heaviest.kg,
            repsAtHeaviest: weights.heaviest.reps,
          },
    mostReps: mostRepsOf(finishedRecords)?.reps ?? null,
  };
}

/** Whether a weighted set beats the weight records, raising them when it is ticked. */
function judgeWeight(baseline: WeightBaseline, candidate: WeightRecord, done: boolean) {
  const atReps = baseline.byReps.get(candidate.reps);
  const beatsAtReps = atReps !== undefined && candidate.kg > atReps;
  const heaviestYet = candidate.kg > baseline.heaviestKg;

  const moreRepsAtHeaviest =
    candidate.kg === baseline.heaviestKg && candidate.reps > baseline.repsAtHeaviest;

  if (done) {
    // A rep count with no record stays without one, so climbing warm-ups there are judged on the heaviest weight only.
    if (beatsAtReps) {
      baseline.byReps.set(candidate.reps, candidate.kg);
    }

    if (heaviestYet || moreRepsAtHeaviest) {
      baseline.heaviestKg = candidate.kg;
      baseline.repsAtHeaviest = candidate.reps;
    }
  }

  return beatsAtReps || heaviestYet || moreRepsAtHeaviest;
}

/**
 * Sets in a workout in progress that beat a PR. A weighted set beats the weight records when it is heavier than the record at
 * its rep count, heavier than every earlier weight, or the heaviest earlier weight for more reps than ever at it. A set with no
 * added weight on a body-only exercise beats the most-reps record with more reps.
 * Each set is judged against the finished workouts' records of its own kind and the ticked sets before it in this workout,
 * so a repeat of a new best isn't best again. With no record of that kind yet, no set is best, since every set of a
 * first workout would otherwise count.
 */
export function findBestSets(
  workout: Workout,
  records: PersonalRecords,
  catalogue = bundledCatalogue,
): BestSets {
  const baselines = new Map<Exercise['id'], Baseline>();
  const ticked = new Set<WorkoutSetId>();
  const unticked = new Set<WorkoutSetId>();

  for (const exercise of workout.exercises) {
    const finishedRecords = records.get(exercise.exerciseId);

    if (finishedRecords === undefined) {
      continue;
    }

    const baseline = baselines.get(exercise.exerciseId) ?? baselineOf(finishedRecords);

    baselines.set(exercise.exerciseId, baseline);

    for (const set of exercise.sets) {
      const candidate = recordCandidate(
        { ...set, exerciseId: exercise.exerciseId, finishedAt: workout.startedAt },
        catalogue,
      );

      let earns = false;

      switch (candidate?.kind) {
        case undefined:
          break;
        case 'weight':
          earns = baseline.weights !== null && judgeWeight(baseline.weights, candidate, set.done);
          break;
        case 'reps':
          earns = baseline.mostReps !== null && candidate.reps > baseline.mostReps;

          if (set.done && baseline.mostReps !== null) {
            baseline.mostReps = Math.max(baseline.mostReps, candidate.reps);
          }

          break;
        default: {
          const _exhaustive: never = candidate;
          void _exhaustive;
        }
      }

      if (earns) {
        (set.done ? ticked : unticked).add(set.id);
      }
    }
  }

  return { ticked, unticked };
}

/** "72.5 kg", in the display unit to the nearest 0.5, or as typed when it is already in that unit. */
export function recordWeightText(record: Pick<WeightRecord, 'weight' | 'unit'>, unit: WeightUnit) {
  const shown = weightIn(record, unit);

  return `${shown.weight} ${shown.unit}`;
}
