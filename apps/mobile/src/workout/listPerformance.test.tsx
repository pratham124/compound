import { UserId } from '@compound/contracts';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, Text } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { noLastTimes } from './lastTime.ts';
import { noPersonalRecords } from './personalRecords.ts';
import { WorkoutLogger } from './WorkoutLogger.tsx';
import { AccountWorkouts, useWorkouts } from './WorkoutProvider.tsx';
import { WorkoutStoreContext } from './WorkoutStoreContext.ts';
import * as workoutModule from './workout.ts';
import { Workout, type WorkoutSet } from './workout.ts';
import { applyWorkoutEdit, type WorkoutEdit } from './workoutEdit.ts';
import { createWorkoutStore } from './workoutStore.ts';
import { openTestDatabase } from './workoutTestDatabase.ts';

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function Root({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <GestureHandlerRootView>{children}</GestureHandlerRootView>
    </SafeAreaProvider>
  );
}

const firstSetId = '00000000-0000-4000-8000-000000000005';
const secondSetId = '00000000-0000-4000-8000-000000000006';

const workout = Workout.parse({
  id: '00000000-0000-4000-8000-000000000003',
  startedAt: 1000,
  finishedAt: null,
  exercises: [
    {
      id: '00000000-0000-4000-8000-000000000004',
      exerciseId: 'Pushups',
      sets: [
        { id: firstSetId, reps: '8', weight: '', unit: 'kg', done: false },
        { id: secondSetId, reps: '8', weight: '', unit: 'kg', done: false },
      ],
    },
  ],
});

function EditableLogger() {
  const [current, setCurrent] = useState(workout);

  const onEdit = useCallback(
    (edit: WorkoutEdit) => setCurrent((latest) => applyWorkoutEdit(latest, edit) ?? latest),
    [],
  );

  const noop = useCallback(() => {}, []);

  return (
    <WorkoutLogger
      workout={current}
      unit="kg"
      error={false}
      finishing={false}
      onEdit={onEdit}
      onRemove={noop}
      onRetry={noop}
      onFinish={noop}
      onAddExercise={noop}
      focus={null}
      onFocusHandled={noop}
      lastTimes={noLastTimes}
      records={noPersonalRecords}
    />
  );
}

// A set row calls shownWeight once per render, so the calls for one set count how often its row rendered.
const shownWeightCalls = jest.spyOn(workoutModule, 'shownWeight');

function rowRenders(setId: string) {
  return shownWeightCalls.mock.calls.filter(([set]: [WorkoutSet, ...unknown[]]) => set.id === setId)
    .length;
}

it('re-renders only the set row that was edited', async () => {
  await render(<EditableLogger />, { wrapper: Root });
  const firstBefore = rowRenders(firstSetId);
  const secondBefore = rowRenders(secondSetId);

  await fireEvent.changeText(screen.getByLabelText('Set 1 reps'), '9');

  expect(rowRenders(firstSetId)).toBeGreaterThan(firstBefore);
  expect(rowRenders(secondSetId)).toBe(secondBefore);
});

it('keeps the actions the same through edits and saves, so memoised rows are not re-rendered by them', async () => {
  const { db, native } = openTestDatabase();

  try {
    await migrateLocalDatabase(db);
    const person = UserId.parse('00000000-0000-4000-8000-000000000001');
    const store = createWorkoutStore(db, person);

    await store.save(workout);

    const seen: Pick<
      ReturnType<typeof useWorkouts>,
      'edit' | 'remove' | 'addExercise' | 'retry' | 'finish' | 'reload' | 'clearFocus'
    >[] = [];

    function Driver() {
      const { edit, remove, addExercise, retry, finish, reload, clearFocus, state } = useWorkouts();
      seen.push({ edit, remove, addExercise, retry, finish, reload, clearFocus });

      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit"
          onPress={() =>
            edit({
              kind: 'reps',
              target: {
                exerciseId: workout.exercises[0]!.id,
                setId: workout.exercises[0]!.sets[1]!.id,
              },
              reps: '11',
            })
          }
        >
          <Text>{state.kind === 'ready' ? 'Ready' : 'Loading'}</Text>
        </Pressable>
      );
    }

    await render(
      <WorkoutStoreContext value={async () => store}>
        <AccountWorkouts userId={person}>
          <Driver />
        </AccountWorkouts>
      </WorkoutStoreContext>,
    );
    await screen.findByText('Ready');
    await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
    await act(async () => {
      await store.byId(workout.id);
    });

    expect(seen.length).toBeGreaterThan(2);
    expect(new Set(seen.map((actions) => actions.edit)).size).toBe(1);
    expect(new Set(seen.map((actions) => actions.remove)).size).toBe(1);
    expect(new Set(seen.map((actions) => actions.finish)).size).toBe(1);
    expect(new Set(seen.map((actions) => actions.addExercise)).size).toBe(1);
  } finally {
    native.close();
  }
});
