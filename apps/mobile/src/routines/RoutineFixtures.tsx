import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '../components/Button.tsx';
import { TabScreen } from '../components/TabScreen.tsx';
import { bundledCatalogue } from '../exercises/catalogue.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { PastWorkout } from '../workout/pastWorkouts.ts';
import { noPersonalRecords } from '../workout/personalRecords.ts';
import { nextWorkoutDay } from '../workout/nextDay.ts';
import { TrainHome } from '../workout/TrainHome.tsx';
import {
  applyRoutineEdit,
  MAX_DAYS,
  NAME_MAX,
  Routine,
  TARGET_REPS,
  type RoutineDayId,
  type RoutineEdit,
} from './routine.ts';
import { RoutineEditor, type EditorStep } from './RoutineEditor.tsx';
import { RoutineMenu } from './RoutineMenu.tsx';
import { DayPage, RoutinePage } from './RoutinePages.tsx';
import { SaveDaySheet } from './SaveDaySheet.tsx';

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const demo = Routine.parse({
  id: id(1),
  name: 'Push pull legs',
  days: [
    {
      id: id(2),
      name: 'Push',
      exercises: [
        { id: id(3), exerciseId: 'Barbell_Bench_Press_-_Medium_Grip', sets: 3, reps: 8 },
        { id: id(4), exerciseId: 'Standing_Military_Press', sets: 3, reps: 10 },
      ],
    },
    {
      id: id(5),
      name: 'Pull',
      exercises: [{ id: id(6), exerciseId: 'Pullups', sets: 1, reps: 1 }],
    },
    { id: id(7), name: 'Legs', exercises: [] },
  ],
});

const { exercises } = bundledCatalogue;

const longestName = exercises.reduce((found, exercise) =>
  exercise.name.length > found.name.length ? exercise : found,
);

// The longest names the editor accepts, every day it allows, the longest catalogue name and the highest targets.
const worst = Routine.parse({
  id: id(10),
  name: 'Push / pull / legs, hypertrophy block 3 (twelve weeks) ✨💪'
    .padEnd(NAME_MAX, 'x')
    .slice(0, NAME_MAX),
  days: Array.from({ length: MAX_DAYS }, (_, day) => ({
    id: id(100 + day),
    name:
      day === 0
        ? 'Oberkörper-Hypertrophie mit Schwerpunkt Rücken und Schultern'
        : day === 1
          ? 'Pectoraux'
          : `Jour ${day + 1}`,
    exercises:
      day === 2
        ? []
        : exercises.slice(0, day === 0 ? 50 : 2).map((exercise, index) => ({
            id: id(1000 + day * 100 + index),
            exerciseId: index === 0 ? longestName.id : exercise.id,
            sets: index === 0 ? 10 : 1,
            reps: index === 0 ? TARGET_REPS.max : 1,
          })),
  })),
});

const lone = Routine.parse({
  id: id(20),
  name: 'A',
  days: [{ id: id(21), name: 'B', exercises: [] }],
});

const DATA = { Demo: demo, Worst: worst, Empty: lone } as const;

/** Routines the save-day sheet lists: Worst has a full one, one with room under the same long name, and one-letter names. */
const SAVE_DAY_ROUTINES: Record<keyof typeof DATA, Routine[]> = {
  Demo: [demo, lone],
  Worst: [
    worst,
    Routine.parse({ ...worst, id: id(11), days: worst.days.slice(0, MAX_DAYS - 1) }),
    ...Array.from({ length: 12 }, (_, index) => Routine.parse({ ...lone, id: id(30 + index) })),
  ],
  Empty: [],
};

/** A workout finished from one day of a routine. */
function finishedDay(routine: Routine, dayIndex: number, startedAt: Date) {
  const done = routine.days[dayIndex];

  return PastWorkout.parse({
    id: id(9000),
    startedAt: startedAt.getTime(),
    finishedAt: startedAt.getTime() + 48 * 60_000,
    exerciseIds: done?.exercises.map((exercise) => exercise.exerciseId) ?? [],
    routineDay: {
      routineId: routine.id,
      dayId: done?.id,
      routineName: routine.name,
      dayName: done?.name,
    },
  });
}

/** When a 48-minute workout that has just finished started. */
const JUST_NOW = new Date(Date.now() - 48 * 60_000);

/** Demo did its first day last week, and Worst its last day in another year, so the long first day is next again. */
const FINISHED: Record<keyof typeof DATA, PastWorkout[]> = {
  Demo: [finishedDay(demo, 0, new Date(Date.now() - 7 * 24 * 3_600_000))],
  Worst: [finishedDay(worst, MAX_DAYS - 1, new Date(2025, 8, 24, 18))],
  Empty: [],
};

const HOME_ROUTINES: Record<keyof typeof DATA, Routine[]> = {
  Demo: [demo, lone],
  Worst: [{ ...worst, currentSince: 1 }, demo],
  Empty: [lone],
};

const VIEWS = ['home', 'done', 'editor', 'routine', 'day', 'save-day'] as const;

/** Dev only: compound://dev-fixtures?fixture=routines&routineView=<view>&routineData=<Demo|Worst|Empty>. */
export function RoutineFixtures() {
  const params = useLocalSearchParams<{ routineView?: string; routineData?: string }>();
  const router = useRouter();
  const { palette } = useAppearance();

  const data =
    params.routineData === 'Worst' || params.routineData === 'Empty' ? params.routineData : 'Demo';

  const view = VIEWS.find((candidate) => candidate === params.routineView) ?? 'editor';
  const [draft, setDraft] = useState<Routine>(DATA[data]);
  const routine = DATA[data];
  const day = routine.days[0];
  const [step, setStep] = useState<EditorStep>('days');
  const [editorDay, setEditorDay] = useState<RoutineDayId | null>(null);
  const [active, setActive] = useState(data === 'Empty');
  const [menuOpen, setMenuOpen] = useState(false);
  const shownDay = draft.days.find((candidate) => candidate.id === editorDay) ?? draft.days[0];
  const edit = (change: RoutineEdit) => setDraft((current) => applyRoutineEdit(current, change));

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {(['Demo', 'Worst', 'Empty'] as const).map((label) => (
          <Button
            key={label}
            palette={palette}
            label={`Routine ${label}`}
            variant="quiet"
            onPress={() => {
              router.setParams({ routineData: label });
              setDraft(DATA[label]);
              setActive(label === 'Empty');
            }}
          />
        ))}
      </View>
      {view === 'save-day' ? (
        <SaveDaySheet
          routines={{ kind: 'ready', routines: SAVE_DAY_ROUTINES[data] }}
          ready
          saving={null}
          notice={data === 'Worst' ? 'Could not save the day. Try again.' : null}
          onSave={() => {}}
          onStepChange={() => {}}
          onRetryRoutines={() => {}}
          onClose={() => {}}
        />
      ) : null}
      {view === 'home' || view === 'done' ? (
        <TabScreen title="Train">
          <TrainHome
            disabled={false}
            starting={false}
            startingDay={null}
            onStart={() => {}}
            onStartDay={() => {}}
            routines={{ kind: 'ready', routines: HOME_ROUTINES[data] }}
            onNewRoutine={() => {}}
            onOpenRoutine={() => {}}
            onRetryRoutines={() => {}}
            past={{
              kind: 'ready',
              workouts: view === 'done' ? [finishedDay(DATA[data], 0, JUST_NOW)] : FINISHED[data],
            }}
            onOpenPast={() => {}}
            onRetryPast={() => {}}
            records={noPersonalRecords}
            unit="kg"
            onOpenRecord={() => {}}
            onSeeAllRecords={() => {}}
          />
        </TabScreen>
      ) : null}
      {view === 'editor' && shownDay !== undefined ? (
        <RoutineEditor
          mode="new"
          routine={draft}
          step={step}
          day={shownDay}
          saving={false}
          failed={data === 'Worst'}
          onStep={setStep}
          onDay={setEditorDay}
          onEdit={edit}
          onAddDay={() => {}}
          onAddExercise={() => {}}
          onSwapExercise={() => {}}
          onClose={() => {}}
          onSave={() => {}}
        />
      ) : null}
      {view === 'routine' ? (
        <View style={{ flex: 1 }}>
          <Button
            palette={palette}
            label="Routine options"
            variant="quiet"
            onPress={() => setMenuOpen(true)}
          />
          <RoutinePage
            routine={draft}
            key={data}
            nextDayId={active ? (nextWorkoutDay(draft, FINISHED[data])?.day.id ?? null) : null}
            refused={data === 'Worst' ? 'move' : null}
            addDayDisabled={draft.days.length >= MAX_DAYS}
            onOpenDay={() => {}}
            onMoveDay={(dayId, to) => edit({ kind: 'move-day', dayId, to })}
            onAddDay={() => {}}
          />
          <RoutineMenu
            active={active}
            visible={menuOpen}
            top={0}
            onAction={(action) => {
              if (action === 'set-active') {
                setActive(true);
              }
            }}
            onDismiss={() => setMenuOpen(false)}
          />
        </View>
      ) : null}
      {view === 'day' && day !== undefined ? (
        <DayPage
          routine={routine}
          day={day}
          starting={false}
          blocked={data === 'Worst' ? 'Finish the workout in progress first.' : null}
          onOpenExercise={() => {}}
          onStart={() => {}}
        />
      ) : null}
    </View>
  );
}
