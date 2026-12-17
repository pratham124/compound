import { UserId } from '@compound/contracts';
import { fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { act } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import LastTimeScreen from '../../app/train/last-time.tsx';
import Train from '../../app/(tabs)/train.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { AccountRoutines } from '../routines/RoutinesProvider.tsx';
import { colors } from '../theme/tokens.ts';
import { AccountWorkouts } from './WorkoutProvider.tsx';
import { WorkoutStoreContext } from './WorkoutStoreContext.ts';
import { Workout } from './workout.ts';
import { createWorkoutStore } from './workoutStore.ts';
import { openTestDatabase } from './workoutTestDatabase.ts';

const person = UserId.parse('00000000-0000-4000-8000-000000000001');

const lastSixthOfJanuary = new Date(new Date().getFullYear(), 0, 6, 10).getTime();

const finished = Workout.parse({
  id: '00000000-0000-4000-8000-000000000030',
  startedAt: 1000,
  finishedAt: lastSixthOfJanuary,
  exercises: [
    {
      id: '00000000-0000-4000-8000-000000000031',
      exerciseId: 'Pushups',
      sets: [
        {
          id: '00000000-0000-4000-8000-000000000032',
          reps: '8',
          weight: '154.5',
          unit: 'lb',
          done: true,
        },
        {
          id: '00000000-0000-4000-8000-000000000033',
          reps: '8',
          weight: '',
          unit: 'kg',
          done: true,
        },
        {
          id: '00000000-0000-4000-8000-000000000034',
          reps: '1',
          weight: '72.5',
          unit: 'kg',
          done: true,
        },
      ],
    },
  ],
});

const active = Workout.parse({
  id: '00000000-0000-4000-8000-000000000003',
  startedAt: 2000,
  finishedAt: null,
  exercises: [
    {
      id: '00000000-0000-4000-8000-000000000004',
      exerciseId: 'Pushups',
      sets: [
        {
          id: '00000000-0000-4000-8000-000000000005',
          reps: '',
          weight: '',
          unit: 'kg',
          done: false,
        },
      ],
    },
  ],
});

async function openLogger({
  routes = { train: Train, 'train/last-time': LastTimeScreen },
  initialUrl = '/train',
} = {}) {
  const { db, native } = openTestDatabase();

  await migrateLocalDatabase(db);
  const store = createWorkoutStore(db, person);

  await store.save(finished);
  await store.save(active);

  const offline = async () => {
    throw new TypeError('Network request failed');
  };

  const app = await renderRouter(routes, {
    initialUrl,
    wrapper: ({ children }) => (
      <GestureHandlerRootView>
        <WorkoutStoreContext value={async () => store}>
          <AccountWorkouts userId={person} refreshUnits={offline}>
            <AccountRoutines userId={null}>{children}</AccountRoutines>
          </AccountWorkouts>
        </WorkoutStoreContext>
      </GestureHandlerRootView>
    ),
  });

  return { app, native };
}

const window = Dimensions.get('window');

afterEach(async () => {
  await act(async () => {
    Dimensions.set({ window });
  });
});

it('opens a sheet from the Last time button with every set in the display unit, and Close goes back to the logger', async () => {
  const { app, native } = await openLogger();

  try {
    await fireEvent.press(
      await screen.findByRole('button', { name: /^Last time, \w+ 6 January, 3 sets$/ }),
    );
    await waitFor(() => expect(screen).toHavePathname('/train/last-time'));
    expect(
      await screen.findByRole('header', { name: /^Last time · \w{3} 6 Jan$/ }),
    ).toBeOnTheScreen();
    expect(screen.getByText('3 sets · Best 72.5 kg × 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Set 1, 70 kg for 8 reps')).toHaveTextContent('170 kg × 8');
    expect(screen.getByLabelText('Set 2, bodyweight for 8 reps')).toHaveTextContent('28 reps');
    expect(screen.getByLabelText('Set 3, 72.5 kg for 1 rep')).toHaveTextContent('372.5 kg × 1');
    expect(screen.getByText('Pushups')).toBeOnTheScreen();

    // ScrollView must be the sole root child of LastTimeSheet with no stickyHeaderIndices so Fabric preserves horizontal header layout.
    let scrollView = screen.getByLabelText('Set 1, 70 kg for 8 reps').parent;

    while (scrollView !== null && scrollView.type !== 'RCTScrollView') {
      scrollView = scrollView.parent;
    }

    expect(scrollView?.type).toBe('RCTScrollView');
    expect(scrollView?.props.stickyHeaderIndices).toBeUndefined();
    expect(scrollView).toHaveStyle({ flex: 1, backgroundColor: colors.light.bg });
    expect(scrollView?.parent?.children).toHaveLength(1);

    if (scrollView !== null) {
      expect(
        within(scrollView).getByRole('header', { name: /^Last time · \w{3} 6 Jan$/ }),
      ).toBeOnTheScreen();
      expect(within(scrollView).getByRole('button', { name: 'Close' })).toBeOnTheScreen();
    }

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen).toHavePathname('/train'));
  } finally {
    await app.unmount();
    native.close();
  }
});

it('widens the set badge and stacks rows at large text sizes so numbers never clip', async () => {
  const { app, native } = await openLogger();

  try {
    await fireEvent.press(await screen.findByRole('button', { name: /^Last time, / }));
    await screen.findByLabelText('Set 1, 70 kg for 8 reps');
    await act(async () => {
      Dimensions.set({ window: { ...window, fontScale: 1 } });
    });
    expect(screen.getByText('1').parent).toHaveStyle({ minWidth: 28 });
    expect(screen.getByLabelText('Set 1, 70 kg for 8 reps')).toHaveStyle({ flexDirection: 'row' });
    await act(async () => {
      Dimensions.set({ window: { ...window, fontScale: 2 } });
    });
    expect(screen.getByText('1').parent).toHaveStyle({ minWidth: 44 });
    expect(screen.getByLabelText('Set 1, 70 kg for 8 reps')).toHaveStyle({
      flexDirection: 'column',
    });
  } finally {
    await app.unmount();
    native.close();
  }
});

it('closes itself when the exercise has no last time to show', async () => {
  const { app, native } = await openLogger({ initialUrl: '/train/last-time?exerciseId=Lunges' });

  try {
    await waitFor(() => expect(screen).toHavePathname('/train'));
    expect(screen.queryByRole('header', { name: /^Last time/ })).toBeNull();
  } finally {
    await app.unmount();
    native.close();
  }
});
