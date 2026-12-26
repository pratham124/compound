import { Exercise } from '@compound/contracts';

import { bundledCatalogue } from '../exercises/catalogue.ts';

import { personalRecords, type RecordSet } from './personalRecords.ts';
import { exerciseRecordRows, latestRecordRows, mostRepsRow, recordListRows } from './recordRows.ts';

const bench = Exercise.shape.id.parse('Barbell_Bench_Press_-_Medium_Grip');
const squat = Exercise.shape.id.parse('Barbell_Squat');
const pushups = Exercise.shape.id.parse('Pushups');

const tuesday = new Date(2026, 10, 3, 10).getTime();
const wednesday = new Date(2026, 10, 4, 10).getTime();
const sunday = new Date(2026, 10, 1, 10).getTime();
const now = new Date(2026, 11, 7);

function set(
  exerciseId: Exercise['id'],
  weight: string,
  reps: string,
  finishedAt: number,
  unit: 'kg' | 'lb' = 'kg',
): RecordSet {
  return { exerciseId, weight, reps, unit, finishedAt };
}

const records = personalRecords([
  set(bench, '70', '8', tuesday),
  set(bench, '60', '12', sunday),
  set(squat, '110', '5', wednesday),
  set(pushups, '10', '1', sunday),
]);

describe('the Personal records list', () => {
  it('lists each exercise by name with its heaviest set and when it was lifted', () => {
    expect(
      recordListRows({ records, catalogue: bundledCatalogue, unit: 'kg', now }).map(
        ({ name, value, detail, date }) => [name, value, detail, date],
      ),
    ).toEqual([
      ['Barbell Bench Press - Medium Grip', '70 kg', 'for 8 reps', 'Tue 3 Nov'],
      ['Barbell Squat', '110 kg', 'for 5 reps', 'Wed 4 Nov'],
      ['Pushups', '10 kg', 'for 1 rep', 'Sun 1 Nov'],
    ]);
  });

  it('reads each row out as one sentence', () => {
    expect(
      recordListRows({ records, catalogue: bundledCatalogue, unit: 'lb', now })[0]?.spoken,
    ).toBe('Barbell Bench Press - Medium Grip, 154.5 lb for 8 reps, Tuesday 3 November');
  });

  it('keeps only the exercises whose name has the search text, ignoring case', () => {
    expect(
      recordListRows({
        records,
        catalogue: bundledCatalogue,
        unit: 'kg',
        now,
        query: ' BARBELL ',
      }).map((row) => row.name),
    ).toEqual(['Barbell Bench Press - Medium Grip', 'Barbell Squat']);
  });
});

describe('the Personal records section on Train', () => {
  it('shows the three exercises with the newest records, newest first', () => {
    const more = personalRecords([
      ...[bench, squat, pushups].map((id, index) => set(id, '50', '5', tuesday + index)),
      set(Exercise.shape.id.parse('Dips_-_Triceps_Version'), '20', '5', sunday),
    ]);

    expect(
      latestRecordRows({ records: more, catalogue: bundledCatalogue, unit: 'kg', now }).map(
        (row) => row.exerciseId,
      ),
    ).toEqual([pushups, squat, bench]);
  });
});

describe("an exercise's records page", () => {
  it('has a row for each rep count from 1 to 12, empty where nothing was lifted', () => {
    const rows = exerciseRecordRows({ records: records.get(bench), unit: 'kg', now });

    expect(
      rows.map((row) => [row.reps, row.record?.weight ?? null, row.record?.date ?? null]),
    ).toEqual([
      [1, null, null],
      [2, null, null],
      [3, null, null],
      [4, null, null],
      [5, null, null],
      [6, null, null],
      [7, null, null],
      [8, '70 kg', 'Tue 3 Nov'],
      [9, null, null],
      [10, null, null],
      [11, null, null],
      [12, '60 kg', 'Sun 1 Nov'],
    ]);
  });
});

describe('most-reps records', () => {
  const both = (repsDay: number, weightDay: number) =>
    personalRecords([set(pushups, '', '25', repsDay), set(pushups, '10', '12', weightDay)]);

  it('show on a list row as the reps, whichever kind of record is newer', () => {
    const row = (records: ReturnType<typeof both>) =>
      recordListRows({ records, catalogue: bundledCatalogue, unit: 'kg', now }).map(
        ({ value, detail, date }) => [value, detail, date],
      );

    expect(row(both(tuesday, sunday))).toEqual([['25 reps', 'most reps', 'Tue 3 Nov']]);
    expect(row(both(sunday, tuesday))).toEqual([['10 kg', 'for 12 reps', 'Tue 3 Nov']]);
  });

  it('read out as most reps with the date', () => {
    expect(
      recordListRows({
        records: both(tuesday, sunday),
        catalogue: bundledCatalogue,
        unit: 'kg',
        now,
      })[0]?.spoken,
    ).toBe('Pushups, most reps 25, Tuesday 3 November');
  });

  it("give the exercise page its Most reps row, and no weight table when there's no weight record", () => {
    const repsOnly = personalRecords([set(pushups, '', '25', tuesday)]).get(pushups);

    expect(mostRepsRow({ records: repsOnly, now })).toMatchObject({
      value: '25 reps',
      date: 'Tue 3 Nov',
    });
    expect(exerciseRecordRows({ records: repsOnly, unit: 'kg', now })).toEqual([]);
    expect(mostRepsRow({ records: records.get(bench), now })).toBeNull();
  });
});
