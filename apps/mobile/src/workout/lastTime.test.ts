import { Exercise } from '@compound/contracts';

import {
  lastTimeButton,
  lastTimeParams,
  lastTimeSet,
  lastTimeSummary,
  parseLastTimeParams,
  type LastTime,
  type LastTimeTarget,
} from './lastTime.ts';
import { WorkoutSet } from './workout.ts';

function set(weight: string, reps: string, unit: 'kg' | 'lb' = 'kg') {
  return WorkoutSet.parse({
    id: '00000000-0000-4000-8000-000000000010',
    reps,
    weight,
    unit,
    done: true,
  });
}

// Tuesday 3 November 2026, mid-morning local time.
const tuesday = new Date(2026, 10, 3, 10).getTime();
const thisYear = new Date(2026, 11, 7);

describe('the Last time button', () => {
  it('shows the short date and reads out the long date and how many sets, as Pratham specified', () => {
    const lastTime: LastTime = {
      finishedAt: tuesday,
      sets: [
        set('70', '8'),
        set('70', '8'),
        set('70', '7'),
        set('', '8'),
        set('60', '10'),
        set('60', '10'),
        set('60', '9'),
      ],
    };

    expect(lastTimeButton(lastTime, thisYear)).toEqual({
      text: 'Last time · Tue 3 Nov',
      spoken: 'Last time, Tuesday 3 November, 7 sets',
    });
  });

  it('says "1 set", not "1 sets"', () => {
    expect(lastTimeButton({ finishedAt: tuesday, sets: [set('70', '8')] }, thisYear).spoken).toBe(
      'Last time, Tuesday 3 November, 1 set',
    );
  });

  it('adds the year when last time was in an earlier year', () => {
    expect(
      lastTimeButton({ finishedAt: tuesday, sets: [set('70', '8')] }, new Date(2027, 0, 5)),
    ).toEqual({
      text: 'Last time · Tue 3 Nov 2026',
      spoken: 'Last time, Tuesday 3 November 2026, 1 set',
    });
  });
});

describe('one set in the Last time sheet', () => {
  it('shows weight with its unit times reps, converted to the display unit', () => {
    expect(lastTimeSet(set('70', '8'), 'kg')).toEqual({
      text: '70 kg × 8',
      spoken: '70 kg for 8 reps',
    });
    expect(lastTimeSet(set('70', '8', 'kg'), 'lb')).toEqual({
      text: '154.5 lb × 8',
      spoken: '154.5 lb for 8 reps',
    });
  });

  it('shows a bodyweight set as its reps', () => {
    expect(lastTimeSet(set('', '8'), 'kg')).toEqual({
      text: '8 reps',
      spoken: 'bodyweight for 8 reps',
    });
  });

  it('says "1 rep", not "1 reps"', () => {
    expect(lastTimeSet(set('', '1'), 'kg')).toEqual({
      text: '1 rep',
      spoken: 'bodyweight for 1 rep',
    });
  });
});

describe('the Last time summary line', () => {
  it('shows set count and the heaviest set, breaking weight ties by highest reps, in the display unit', () => {
    const session: LastTime = {
      finishedAt: tuesday,
      sets: [set('10', '8'), set('10', '10'), set('', '12')],
    };

    expect(lastTimeSummary(session, 'kg')).toBe('3 sets · Best 10 kg × 10');
    expect(lastTimeSummary({ finishedAt: tuesday, sets: [set('70', '8', 'kg')] }, 'lb')).toBe(
      '1 set · Best 154.5 lb × 8',
    );
  });

  it('shows set count and total reps for bodyweight-only sessions', () => {
    expect(
      lastTimeSummary({ finishedAt: tuesday, sets: [set('', '12'), set('', '8')] }, 'kg'),
    ).toBe('2 sets · 20 reps');
    expect(lastTimeSummary({ finishedAt: tuesday, sets: [set('', '1')] }, 'kg')).toBe(
      '1 set · 1 rep',
    );
  });
});

describe('the params that carry last time to its sheet', () => {
  const target: LastTimeTarget = {
    exerciseId: Exercise.shape.id.parse('Pushups'),
    unit: 'lb',
    lastTime: { finishedAt: tuesday, sets: [set('70', '8'), set('', '1')] },
  };

  it('read back as what was written', () => {
    expect(parseLastTimeParams(lastTimeParams(target))).toEqual(target);
  });

  it.each([
    ['no params', {}],
    ['an exercise repeated', { ...lastTimeParams(target), exerciseId: ['Pushups', 'Lunges'] }],
    ['an unknown unit', { ...lastTimeParams(target), unit: 'stone' }],
    ['numbers that are not JSON', { ...lastTimeParams(target), lastTime: '{' }],
    [
      'numbers with no sets',
      { ...lastTimeParams(target), lastTime: JSON.stringify({ finishedAt: tuesday, sets: [] }) },
    ],
  ])('read %s as none', (_case, params) => {
    expect(parseLastTimeParams(params)).toBeNull();
  });
});
