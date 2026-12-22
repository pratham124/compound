import { Exercise } from '@compound/contracts';
import fc from 'fast-check';

import {
  mostRepsOf,
  personalRecords,
  findBestSets,
  recordWeightText,
  weightsOf,
  type RecordSet,
} from './personalRecords.ts';
import { RoutineDay } from '../routines/routine.ts';
import { Workout, WorkoutId } from './workout.ts';
import { workoutFromDay } from './workoutFromDay.ts';

const bench = Exercise.shape.id.parse('Barbell_Bench_Press_-_Medium_Grip');
const squat = Exercise.shape.id.parse('Barbell_Squat');
const pushups = Exercise.shape.id.parse('Pushups');

// Tuesday 3 November 2026 and Friday 18 September 2026.
const tuesday = new Date(2026, 10, 3, 10).getTime();
const september = new Date(2026, 8, 18, 10).getTime();

function set(
  weight: string,
  reps: string,
  finishedAt = tuesday,
  unit: 'kg' | 'lb' = 'kg',
  exerciseId = bench,
): RecordSet {
  return { exerciseId, weight, reps, unit, finishedAt };
}

describe('the heaviest weight at each rep count', () => {
  it('keeps the heaviest set for each rep count from 1 to 12, per exercise', () => {
    const records = personalRecords([
      set('80', '3'),
      set('85', '3'),
      set('82.5', '3'),
      set('70', '8'),
      set('100', '5', tuesday, 'kg', squat),
    ]);

    expect(
      [...(weightsOf(records.get(bench))?.byReps ?? [])].map(([reps, record]) => [
        reps,
        record.weight,
      ]),
    ).toEqual([
      [3, '85'],
      [8, '70'],
    ]);
    expect(weightsOf(records.get(squat))?.byReps.get(5)?.weight).toBe('100');
  });

  it('ignores sets of more than 12 reps', () => {
    const records = personalRecords([set('40', '13'), set('30', '20')]);

    expect(records.has(bench)).toBe(false);
  });

  it('dates a record from the first workout that lifted it, not a later one that only matched it', () => {
    const records = personalRecords([set('85', '1', tuesday), set('85', '1', september)]);

    expect(weightsOf(records.get(bench))?.byReps.get(1)?.finishedAt).toBe(september);
  });
});

describe('weights stored in kg and lb', () => {
  it('compares a lb set with a kg set by their real weight', () => {
    // 160 lb is 72.6 kg, so it beats 72.5 kg; 150 lb (68 kg) doesn't.
    const records = personalRecords([
      set('72.5', '8'),
      set('160', '8', tuesday, 'lb'),
      set('150', '6', tuesday, 'lb'),
      set('70', '6'),
    ]);

    expect(weightsOf(records.get(bench))?.byReps.get(8)).toMatchObject({
      weight: '160',
      unit: 'lb',
    });
    expect(weightsOf(records.get(bench))?.byReps.get(6)).toMatchObject({
      weight: '70',
      unit: 'kg',
    });
  });

  it('shows a record in the display unit to the nearest 0.5, and as typed in its own unit', () => {
    const records = personalRecords([set('160', '8', tuesday, 'lb')]);
    const record = weightsOf(records.get(bench))?.byReps.get(8);

    expect(
      record === undefined
        ? null
        : [recordWeightText(record, 'lb'), recordWeightText(record, 'kg')],
    ).toEqual(['160 lb', '72.5 kg']);
  });
});

describe('sets with no weight', () => {
  it('make a weight record never, and a most-reps record only on a body-only exercise', () => {
    const weighted = fc.record({
      weight: fc.integer({ min: 1, max: 4000 }).map((half) => String(half / 2)),
      reps: fc.integer({ min: 1, max: 15 }).map(String),
      unit: fc.constantFrom<'kg' | 'lb'>('kg', 'lb'),
      finishedAt: fc.integer({ min: 0, max: 1000 }),
    });

    const weightless = fc.record({
      weight: fc.constantFrom('', ' ', '0', '0.0'),
      reps: fc.integer({ min: 1, max: 999 }).map(String),
      unit: fc.constantFrom<'kg' | 'lb'>('kg', 'lb'),
      finishedAt: fc.integer({ min: 0, max: 1000 }),
    });

    fc.assert(
      fc.property(
        fc.constantFrom(bench, pushups),
        fc.array(weighted),
        fc.array(weightless),
        (exerciseId, lifted, bodyweight) => {
          const withWeight = lifted.map((one) => ({ ...one, exerciseId }));

          const mixed = [
            ...withWeight,
            ...bodyweight.map((one) => ({ ...one, exerciseId })),
          ].reverse();

          const records = personalRecords(mixed).get(exerciseId);

          expect(weightsOf(records)).toEqual(
            weightsOf(personalRecords(withWeight).get(exerciseId)),
          );
          expect(mostRepsOf(records)?.reps ?? null).toBe(
            exerciseId === pushups && bodyweight.length > 0
              ? Math.max(...bodyweight.map((one) => Number(one.reps)))
              : null,
          );
        },
      ),
    );
  });

  it('on a barbell exercise leave no record at all, whatever the reps', () => {
    expect(personalRecords([set('', '20'), set('0', '30')]).has(bench)).toBe(false);
  });
});

describe('the most reps on a body-only exercise', () => {
  it('counts sets with a blank or zero weight, with no 12-rep cap, dated when first reached', () => {
    const records = personalRecords([
      set('', '15', tuesday, 'kg', pushups),
      set('0', '40', tuesday, 'kg', pushups),
      set(' ', '40', september, 'lb', pushups),
    ]);

    expect(records.get(pushups)).toEqual({
      kind: 'reps',
      mostReps: { kind: 'reps', reps: 40, finishedAt: september },
      latest: september,
    });
  });

  it('keeps added weight in the weight table, so an exercise can have both kinds', () => {
    const records = personalRecords([
      set('10', '12', september, 'kg', pushups),
      set('', '25', tuesday, 'kg', pushups),
    ]).get(pushups);

    expect([records?.kind, weightsOf(records)?.heaviest.weight, mostRepsOf(records)?.reps]).toEqual(
      ['both', '10', 25],
    );
  });
});

describe('the heaviest set for an exercise, for the records list', () => {
  it('is its heaviest weight, at the most reps when two rep counts share it', () => {
    const records = personalRecords([
      set('100', '3'),
      set('120', '1'),
      set('120', '2'),
      set('90', '8'),
    ]);

    expect(weightsOf(records.get(bench))?.heaviest).toMatchObject({ weight: '120', reps: 2 });
  });
});

describe('a logged set that beats a PR', () => {
  type Logged = { weight: string; reps: string; done?: boolean; unit?: 'kg' | 'lb' };

  function workout(...exercises: [string, Logged[]][]) {
    return Workout.parse({
      id: '00000000-0000-4000-8000-000000000001',
      startedAt: 1000,
      finishedAt: null,
      exercises: exercises.map(([exerciseId, sets], position) => ({
        id: `00000000-0000-4000-8000-00000000010${position}`,
        exerciseId,
        sets: sets.map((one, index) => ({
          id: `00000000-0000-4000-8000-0000000002${position}${index}`,
          unit: 'kg',
          done: true,
          ...one,
        })),
      })),
    });
  }

  // Last time's bench: 70 kg for 8 and 80 kg for 3.
  const before = personalRecords([set('70', '8'), set('80', '3')]);

  function bestTicked(current: Workout, records = before) {
    return [...findBestSets(current, records).ticked].map((id) => id.slice(-2));
  }

  describe("Pratham's examples, with one record of 80 kg for 5", () => {
    const onlyRecord = personalRecords([set('80', '5')]);

    it.each([
      ['82.5', '5', 'heavier than the record at 5 reps', true],
      ['85', '3', 'heavier than every earlier weight', true],
      ['80', '6', 'the heaviest weight, for more reps than ever at it', true],
      ['80', '5', 'the record repeated', false],
      ['80', '3', 'the heaviest weight for fewer reps', false],
      ['40', '12', 'a light set at a rep count with no record', false],
      ['60', '3', 'lighter, at a rep count with no record', false],
      ['75', '8', 'lighter, for more reps', false],
    ])('%s kg × %s, %s: Best yet %s', (weight, reps, _why, earns) => {
      expect(bestTicked(workout([bench, [{ weight, reps }]]), onlyRecord)).toEqual(
        earns ? ['00'] : [],
      );
    });

    it('counts the heaviest weight of earlier sets in this workout too', () => {
      expect(
        bestTicked(
          workout([
            bench,
            [
              { weight: '85', reps: '3' },
              { weight: '85', reps: '3' },
              { weight: '85', reps: '4' },
            ],
          ]),
          onlyRecord,
        ),
      ).toEqual(['00', '02']);
    });
  });

  it('counts earlier sets of this workout, so a repeat of a new best is not best again', () => {
    expect(
      bestTicked(
        workout(
          [
            bench,
            [
              { weight: '72.5', reps: '8' },
              { weight: '72.5', reps: '8' },
            ],
          ],
          [bench, [{ weight: '72.5', reps: '8' }]],
        ),
      ),
    ).toEqual(['00']);
  });

  it('knows which unticked sets would earn Best yet when ticked, judged against the ticked sets before them only', () => {
    const current = workout([
      bench,
      [
        { weight: '75', reps: '8', done: false },
        { weight: '72.5', reps: '8', done: false },
        { weight: '60', reps: '8', done: false },
      ],
    ]);

    expect([...findBestSets(current, before).unticked].map((id) => id.slice(-2))).toEqual([
      '00',
      '01',
    ]);
    expect(bestTicked(current)).toEqual([]);
  });

  it("never counts a routine day's untouched target sets as best, ticked or not, since their weight is blank", () => {
    const day = RoutineDay.parse({
      id: '00000000-0000-7000-8000-000000000501',
      name: 'Push',
      exercises: [
        { id: '00000000-0000-7000-8000-000000000502', exerciseId: bench, sets: 3, reps: 1 },
      ],
    });

    let n = 600;

    const started = workoutFromDay({
      id: WorkoutId.parse('00000000-0000-7000-8000-000000000599'),
      startedAt: 1000,
      day,
      unit: 'kg',
      newId: () => `00000000-0000-7000-8000-000000000${n++}`,
    });

    const bestSets = findBestSets(started, before);

    expect([bestSets.ticked.size, bestSets.unticked.size]).toEqual([0, 0]);
  });

  it('never makes warm-up sets best that climb at a rep count with no record, while each is lighter than the heaviest earlier weight', () => {
    // At 5 reps there is no record; 40, 50 and 60 kg are all lighter than 80 kg.
    expect(
      bestTicked(
        workout([
          bench,
          [
            { weight: '40', reps: '5' },
            { weight: '50', reps: '5' },
            { weight: '60', reps: '5' },
          ],
        ]),
      ),
    ).toEqual([]);
  });

  it('compares a set in lb with records in kg by real weight', () => {
    // 160 lb is 72.6 kg and beats 70 kg; 154 lb is 69.9 kg and doesn't.
    expect(
      bestTicked(
        workout([
          bench,
          [
            { weight: '154', reps: '8', unit: 'lb' },
            { weight: '160', reps: '8', unit: 'lb' },
          ],
        ]),
      ),
    ).toEqual(['01']);
  });

  it('never makes a set with no weight best, nor any set of an exercise with no records yet', () => {
    expect(
      bestTicked(
        workout(
          [
            bench,
            [
              { weight: '', reps: '12' },
              { weight: '0', reps: '20' },
            ],
          ],
          [
            squat,
            [
              { weight: '200', reps: '1' },
              { weight: '210', reps: '1' },
            ],
          ],
        ),
      ),
    ).toEqual([]);
  });
});

describe('Best yet on a body-only exercise', () => {
  type Logged = { weight: string; reps: string; done?: boolean };

  function pushupsWorkout(sets: Logged[]) {
    return Workout.parse({
      id: '00000000-0000-4000-8000-000000000001',
      startedAt: 1000,
      finishedAt: null,
      exercises: [
        {
          id: '00000000-0000-4000-8000-000000000100',
          exerciseId: pushups,
          sets: sets.map((one, index) => ({
            id: `00000000-0000-4000-8000-00000000020${index}`,
            unit: 'kg',
            done: true,
            ...one,
          })),
        },
      ],
    });
  }

  function bestSetsOf(sets: Logged[], records: RecordSet[]) {
    const bestSets = findBestSets(pushupsWorkout(sets), personalRecords(records));

    return {
      ticked: [...bestSets.ticked].map((id) => id.slice(-1)),
      unticked: [...bestSets.unticked].map((id) => id.slice(-1)),
    };
  }

  const twenty = set('', '20', tuesday, 'kg', pushups);

  it('makes a set with no added weight and more reps than the most-reps record best, once', () => {
    expect(
      bestSetsOf(
        [
          { weight: '', reps: '20' },
          { weight: '0', reps: '21' },
          { weight: '', reps: '21' },
          { weight: '', reps: '25', done: false },
        ],
        [twenty],
      ),
    ).toEqual({ ticked: ['1'], unticked: ['3'] });
  });

  it('finds no best set without an earlier most-reps record, even with weight records or on a first workout', () => {
    expect(
      bestSetsOf([{ weight: '', reps: '50' }], [set('10', '12', tuesday, 'kg', pushups)]),
    ).toEqual({
      ticked: [],
      unticked: [],
    });
    expect(bestSetsOf([{ weight: '', reps: '50' }], [])).toEqual({ ticked: [], unticked: [] });
  });

  it('judges added weight only against weight records', () => {
    expect(bestSetsOf([{ weight: '5', reps: '30' }], [twenty])).toEqual({
      ticked: [],
      unticked: [],
    });
    expect(
      bestSetsOf([{ weight: '12.5', reps: '8' }], [twenty, set('10', '8', tuesday, 'kg', pushups)]),
    ).toEqual({ ticked: ['0'], unticked: [] });
  });
});
