import type { Exercise } from '@compound/contracts';

import type { Catalogue } from '../exercises/catalogue.ts';
import { longDayText, shortDayText } from './lastTime.ts';
import {
  MAX_RECORD_REPS,
  mostRepsOf,
  recordWeightText,
  weightsOf,
  type ExerciseRecords,
  type PersonalRecords,
  type RepsRecord,
  type WeightRecord,
} from './personalRecords.ts';
import type { WeightUnit } from './workout.ts';

/** One exercise in a list of records: its heaviest set ("70 kg" over "for 8 reps") or its most reps ("25 reps" over "most reps"), and the date. */
export type RecordRow = {
  exerciseId: Exercise['id'];
  name: string;
  value: string;
  detail: string;
  date: string;
  spoken: string;
};

type Shown = { unit: WeightUnit; now?: Date | undefined };

type Named = Shown & { catalogue: Catalogue };

const TRAIN_SECTION_ROWS = 3;

function repsText(reps: number) {
  return reps === 1 ? '1 rep' : `${reps} reps`;
}

/** The record a list row shows: the heaviest set, or the most reps, whichever was set later when there are both. */
function shownRecord(records: ExerciseRecords): WeightRecord | RepsRecord {
  switch (records.kind) {
    case 'weight':
      return records.weights.heaviest;
    case 'reps':
      return records.mostReps;
    case 'both':
      return records.mostReps.finishedAt > records.weights.heaviest.finishedAt
        ? records.mostReps
        : records.weights.heaviest;
    default: {
      const _exhaustive: never = records;

      return _exhaustive;
    }
  }
}

function recordRow(
  exerciseId: Exercise['id'],
  records: ExerciseRecords,
  { catalogue, unit, now }: Named,
): RecordRow {
  const name = catalogue.nameOf(exerciseId);
  const record = shownRecord(records);
  const date = shortDayText(record.finishedAt, now);
  const longDate = longDayText(record.finishedAt, now);

  switch (record.kind) {
    case 'weight': {
      const value = recordWeightText(record, unit);
      const detail = `for ${repsText(record.reps)}`;

      return {
        exerciseId,
        name,
        value,
        detail,
        date,
        spoken: `${name}, ${value} ${detail}, ${longDate}`,
      };
    }

    case 'reps':
      return {
        exerciseId,
        name,
        value: repsText(record.reps),
        detail: 'most reps',
        date,
        spoken: `${name}, most reps ${record.reps}, ${longDate}`,
      };
    default: {
      const _exhaustive: never = record;

      return _exhaustive;
    }
  }
}

/** Every exercise with a record, by name, keeping only names that contain `query`. */
export function recordListRows({
  records,
  query = '',
  ...shown
}: Named & { records: PersonalRecords; query?: string }) {
  const wanted = query.trim().toLocaleLowerCase();

  return [...records]
    .flatMap(([exerciseId, exercise]) => {
      const row = recordRow(exerciseId, exercise, shown);

      return row.name.toLocaleLowerCase().includes(wanted) ? [row] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** The exercises whose records were set most recently, newest first, for Train. */
export function latestRecordRows({ records, ...shown }: Named & { records: PersonalRecords }) {
  return [...records]
    .sort(([, a], [, b]) => b.latest - a.latest)
    .slice(0, TRAIN_SECTION_ROWS)
    .map(([exerciseId, exercise]) => recordRow(exerciseId, exercise, shown));
}

export type RepRow = {
  reps: number;
  record: { weight: string; date: string; spoken: string } | null;
};

function repRecord(record: WeightRecord | undefined, { unit, now }: Shown) {
  if (record === undefined) {
    return null;
  }

  const weight = recordWeightText(record, unit);

  return {
    weight,
    date: shortDayText(record.finishedAt, now),
    spoken: `${weight}, ${longDayText(record.finishedAt, now)}`,
  };
}

/** One row per rep count from 1 to 12, with the heaviest weight at it or null where none was lifted; none without weight records. */
export function exerciseRecordRows({
  records,
  ...shown
}: Shown & { records: ExerciseRecords | undefined }): RepRow[] {
  const weights = weightsOf(records);

  return weights === null
    ? []
    : Array.from({ length: MAX_RECORD_REPS }, (_, index) => ({
        reps: index + 1,
        record: repRecord(weights.byReps.get(index + 1), shown),
      }));
}

/** The exercise page's Most reps row, or null without a most-reps record. */
export function mostRepsRow({
  records,
  now,
}: {
  records: ExerciseRecords | undefined;
  now?: Date | undefined;
}) {
  const mostReps = mostRepsOf(records);

  return mostReps === null
    ? null
    : {
        value: repsText(mostReps.reps),
        date: shortDayText(mostReps.finishedAt, now),
        spoken: `Most reps, ${repsText(mostReps.reps)}, ${longDayText(mostReps.finishedAt, now)}`,
      };
}
