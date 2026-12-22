import { Exercise } from '@compound/contracts';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { noPersonalRecords, personalRecords } from '../personalRecords.ts';
import { PersonalRecordsSection } from './PersonalRecordsSection.tsx';

const thisYear = new Date().getFullYear();

const records = personalRecords(
  ['Barbell_Squat', 'Barbell_Deadlift', 'Pushups', 'Barbell_Bench_Press_-_Medium_Grip'].map(
    (id, index) => ({
      exerciseId: Exercise.shape.id.parse(id),
      weight: String(100 + index),
      reps: '5',
      unit: 'kg' as const,
      finishedAt: new Date(thisYear, 0, 10 + index, 10).getTime(),
    }),
  ),
);

it('says how to set a record when there are none, with no See all records', async () => {
  await render(
    <PersonalRecordsSection
      records={noPersonalRecords}
      unit="kg"
      onOpenRecord={() => {}}
      onSeeAll={() => {}}
    />,
  );

  expect(screen.getByText('No records yet. Finish a workout to set one.')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'See all records' })).toBeNull();
});

it('shows the three newest records, opens one, and opens the full list from See all records', async () => {
  const open = jest.fn();
  const seeAll = jest.fn();

  await render(
    <PersonalRecordsSection records={records} unit="kg" onOpenRecord={open} onSeeAll={seeAll} />,
  );

  expect(screen.getAllByRole('button').map((row) => row.props.accessibilityLabel)).toEqual([
    expect.stringMatching(/^Barbell Bench Press - Medium Grip, 103 kg for 5 reps, \w+ 13 January$/),
    expect.stringMatching(/^Pushups, 102 kg for 5 reps, /),
    expect.stringMatching(/^Barbell Deadlift, 101 kg for 5 reps, /),
    'See all records',
  ]);

  await fireEvent.press(screen.getByRole('button', { name: /^Pushups/ }));
  expect(open).toHaveBeenCalledWith('Pushups');
  await fireEvent.press(screen.getByRole('button', { name: 'See all records' }));
  expect(seeAll).toHaveBeenCalledTimes(1);
});
