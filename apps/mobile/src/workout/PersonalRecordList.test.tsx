import { Exercise } from '@compound/contracts';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { PersonalRecordList } from './PersonalRecordList.tsx';
import { noPersonalRecords, personalRecords } from './personalRecords.ts';

const records = personalRecords(
  ['Barbell_Squat', 'Pushups', 'Barbell_Bench_Press_-_Medium_Grip'].map((id) => ({
    exerciseId: Exercise.shape.id.parse(id),
    weight: '60',
    reps: '8',
    unit: 'kg' as const,
    finishedAt: Date.now(),
  })),
);

it('lists every exercise with a record by name, and narrows the list as a name is searched', async () => {
  await render(<PersonalRecordList records={records} unit="kg" onOpen={() => {}} />);

  expect(
    screen.getAllByRole('button').map((row) => row.props.accessibilityLabel.split(',')[0]),
  ).toEqual(['Barbell Bench Press - Medium Grip', 'Barbell Squat', 'Pushups']);

  await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'squat');
  expect(
    screen.getAllByRole('button').map((row) => row.props.accessibilityLabel.split(',')[0]),
  ).toEqual(['Barbell Squat']);

  await fireEvent.changeText(screen.getByLabelText('Search exercises'), 'curl');
  expect(screen.getByText('No records for that name.')).toBeOnTheScreen();
});

it('says how to set a record, with no search field, when there are none', async () => {
  await render(<PersonalRecordList records={noPersonalRecords} unit="kg" onOpen={() => {}} />);

  expect(screen.getByText('No records yet. Finish a workout to set one.')).toBeOnTheScreen();
  expect(screen.queryByLabelText('Search exercises')).toBeNull();
});
