import { Exercise } from '@compound/contracts';
import { act, render, screen, within } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

import { ExerciseRecords } from './ExerciseRecords.tsx';
import { personalRecords } from './personalRecords.ts';

const bench = Exercise.shape.id.parse('Barbell_Bench_Press_-_Medium_Grip');
const thisYear = new Date().getFullYear();

const records = personalRecords([
  {
    exerciseId: bench,
    weight: '70',
    reps: '8',
    unit: 'kg',
    finishedAt: new Date(thisYear, 0, 6, 10).getTime(),
  },
  {
    exerciseId: bench,
    weight: '85',
    reps: '1',
    unit: 'kg',
    finishedAt: new Date(thisYear, 0, 5, 10).getTime(),
  },
]).get(bench);

it('shows a row for each rep count from 1 to 12 in the display unit, and no estimated one-rep max', async () => {
  await render(
    <ExerciseRecords name="Barbell Bench Press - Medium Grip" records={records} unit="lb" />,
  );

  expect(screen.queryByText(/one-rep max/i)).toBeNull();
  expect(screen.getByLabelText(/^1 rep, 187\.5 lb, \w+ 5 January$/)).toBeOnTheScreen();
  expect(screen.getByLabelText(/^8 reps, 154\.5 lb, \w+ 6 January$/)).toBeOnTheScreen();
  expect(screen.getAllByLabelText(/^\d+ reps?, no record yet$/)).toHaveLength(10);
});

it('says how to set a record, with no table, for an exercise with none', async () => {
  await render(<ExerciseRecords name="Pushups" records={undefined} unit="kg" />);

  expect(screen.getByText('No records yet. Finish a workout to set one.')).toBeOnTheScreen();
  expect(screen.queryByText('Records by reps')).toBeNull();
});

describe('a body-only exercise', () => {
  const pushups = Exercise.shape.id.parse('Pushups');
  const fifth = new Date(thisYear, 0, 5, 10).getTime();

  it('shows Most reps with its date, and no weight table without added weight', async () => {
    const repsOnly = personalRecords([
      { exerciseId: pushups, weight: '', reps: '25', unit: 'kg', finishedAt: fifth },
    ]).get(pushups);

    await render(<ExerciseRecords name="Pushups" records={repsOnly} unit="kg" />);

    expect(screen.getByLabelText(/^Most reps, 25 reps, \w+ 5 January$/)).toBeOnTheScreen();
    expect(screen.queryByText('Records by reps')).toBeNull();
  });

  it('shows both Most reps and the weight table when it has both kinds', async () => {
    const both = personalRecords([
      { exerciseId: pushups, weight: '', reps: '25', unit: 'kg', finishedAt: fifth },
      { exerciseId: pushups, weight: '10', reps: '12', unit: 'kg', finishedAt: fifth },
    ]).get(pushups);

    await render(<ExerciseRecords name="Pushups" records={both} unit="kg" />);

    expect(screen.getByLabelText(/^Most reps, 25 reps, /)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^12 reps, 10 kg, /)).toBeOnTheScreen();
  });
});

describe('at larger text sizes', () => {
  const window = Dimensions.get('window');

  afterEach(async () => {
    await act(async () => {
      Dimensions.set({ window });
    });
  });

  it('puts the date under the weight in one column beside the reps, so neither squeezes the other', async () => {
    Dimensions.set({ window: { ...window, fontScale: 2 } });
    await render(
      <ExerciseRecords name="Barbell Bench Press - Medium Grip" records={records} unit="kg" />,
    );

    const weight = screen.getByText('70 kg');
    const column = weight.parent;

    expect(column === null ? null : within(column).getByText(/^\w{3} 6 Jan$/)).toBeOnTheScreen();
    expect(column === null ? null : within(column).queryByText('8')).toBeNull();
    expect(screen.queryByText('Date', { includeHiddenElements: true })).toBeNull();
  });

  it('keeps reps, weight and date in three columns at the default size', async () => {
    Dimensions.set({ window: { ...window, fontScale: 1 } });
    await render(
      <ExerciseRecords name="Barbell Bench Press - Medium Grip" records={records} unit="kg" />,
    );

    expect(screen.getByText('Date', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByText('70 kg').parent?.parent).toBe(screen.getByText('8').parent);
  });
});
