import { UserId } from '@compound/contracts';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import RootLayout from '../../app/_layout.tsx';
import TabsLayout from '../../app/(tabs)/_layout.tsx';
import Train from '../../app/(tabs)/train.tsx';
import RoutineScreen from '../../app/train/routine.tsx';
import RoutineDay from '../../app/train/routine-day.tsx';
import WorkoutFinished from '../../app/train/workout-finished.tsx';
import PastWorkouts from '../../app/train/workouts.tsx';
import { AuthClientContext, type ShellAuthClient } from '../auth/AuthClientContext.tsx';
import { migrateLocalDatabase } from '../localDatabase/migrations.ts';
import { WorkoutStoreContext } from '../workout/WorkoutStoreContext.ts';
import { createWorkoutStore, type WorkoutStore } from '../workout/workoutStore.ts';
import { openTestDatabase } from '../workout/workoutTestDatabase.ts';
import { RoutineStoreContext } from './RoutineStoreContext.ts';
import { createRoutineStore, type RoutineStore } from './routineStore.ts';

// Loads the fetch polyfill before a test replaces it.
void globalThis.fetch;

const person = UserId.parse('00000000-0000-4000-8000-000000000001');

const authClient: ShellAuthClient = {
  useSession: () => ({
    data: { user: { id: person, name: 'Test person', email: 'person@example.test' } },
    isPending: false,
  }),
  getCookie: async () => '',
  signOut: async () => {},
};

/** Opens a routine page's options menu, at a made-up place because Jest lays nothing out. */
export async function openOptions() {
  jest.spyOn(View.prototype, 'measureInWindow').mockImplementation((...args) => {
    const [callback] = args;

    if (callback instanceof Function) {
      callback(373, 100, 1, 1);
    }
  });
  await fireEvent.press(await screen.findByRole('button', { name: 'Routine options' }));
}

export async function chooseOption(name: string) {
  await openOptions();
  await fireEvent.press(await screen.findByRole('menuitem', { name }));
}

type TrainApp = {
  routines: RoutineStore;
  workouts: WorkoutStore;
  /** Opens the app; the overrides replace what the app itself is given, not `routines` and `workouts` above. */
  open: (
    url: string,
    overrides?: { routines?: RoutineStore; workouts?: WorkoutStore },
  ) => Promise<void>;
};

/** Train and the screens around it through the real router, on a real SQLite database, with every request failing. */
export async function withTrainApp(run: (app: TrainApp) => Promise<void>) {
  const { db, native } = openTestDatabase();
  const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Airplane mode'));
  let rendered: Awaited<ReturnType<typeof renderRouter>> | undefined;

  try {
    await migrateLocalDatabase(db);
    const routines = createRoutineStore(db, person);
    const workouts = createWorkoutStore(db, person);

    await run({
      routines,
      workouts,
      open: async (url, overrides = {}) => {
        const openRoutines = async () => overrides.routines ?? routines;
        const openWorkouts = async () => overrides.workouts ?? workouts;

        function Wrapper({ children }: { children: ReactNode }) {
          return (
            <AuthClientContext value={authClient}>
              <WorkoutStoreContext value={openWorkouts}>
                <RoutineStoreContext value={openRoutines}>{children}</RoutineStoreContext>
              </WorkoutStoreContext>
            </AuthClientContext>
          );
        }

        rendered = await renderRouter(
          {
            _layout: RootLayout,
            '(tabs)/_layout': TabsLayout,
            '(tabs)/train': Train,
            'train/routine': RoutineScreen,
            'train/routine-day': RoutineDay,
            'train/workout-finished': WorkoutFinished,
            'train/workouts': PastWorkouts,
          },
          { initialUrl: url, wrapper: Wrapper },
        );
      },
    });
  } finally {
    await rendered?.unmount();
    network.mockRestore();
    native.close();
  }
}
