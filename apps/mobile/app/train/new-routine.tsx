import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { RoutineDayId, type RoutineExerciseId } from '../../src/routines/routine.ts';
import { RoutineEditor, type EditorStep } from '../../src/routines/RoutineEditor.tsx';
import { useRoutines } from '../../src/routines/RoutinesProvider.tsx';
import { uuidv7 } from '../../src/localDatabase/uuidv7.ts';

export default function NewRoutineScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ day?: string }>();
  const { state, draft, draftDirty, openDraft, editDraft, saveDraft, closeDraft } = useRoutines();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const leaving = useRef(false);
  const mounted = useRef(false);

  const [mode] = useState<'new' | 'edit'>(() =>
    draft !== null &&
    state.kind === 'ready' &&
    state.routines.some((routine) => routine.id === draft.id)
      ? 'edit'
      : 'new',
  );

  const [step, setStep] = useState<EditorStep>(mode === 'edit' ? 'days' : 'name');
  const asked = RoutineDayId.safeParse(params.day);
  const [dayId, setDayId] = useState<RoutineDayId | null>(asked.success ? asked.data : null);

  // Every way out (✕, swipe down, Android back) is a removal of this screen, so one guard asks before an edited draft is lost.
  const allowRemoval = usePreventRemove(draftDirty && !discarding, ({ repeat }) => {
    if (leaving.current) {
      return;
    }

    Alert.alert('Discard changes?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          setDiscarding(true);
          repeat();
        },
      },
    ]);
  });

  // Opened by a link rather than from Train or a routine, which open the draft before coming here.
  useEffect(() => {
    if (draft === null && !leaving.current) {
      openDraft();
    }
  }, [draft, openDraft]);

  // A swipe down closes the screen without going through ✕, so the draft is dropped when the screen goes.
  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      leaving.current = true;
      closeDraft();
    };
  }, [closeDraft]);

  const onClose = useCallback(() => {
    if (!leaving.current) {
      router.back();
    }
  }, [router]);

  const onStep = useCallback((next: EditorStep) => {
    if (!leaving.current) {
      setStep(next);
    }
  }, []);

  const onAddExercise = useCallback(
    (dayToFill: RoutineDayId) =>
      router.push({ pathname: '/train/routine-exercise', params: { day: dayToFill } }),
    [router],
  );

  const onSwapExercise = useCallback(
    (dayToFill: RoutineDayId, rowId: RoutineExerciseId) =>
      router.push({ pathname: '/train/routine-exercise', params: { day: dayToFill, swap: rowId } }),
    [router],
  );

  const day = draft?.days.find((candidate) => candidate.id === dayId) ?? draft?.days[0];

  if (draft === null || day === undefined) {
    return null;
  }

  async function save() {
    if (leaving.current) {
      return;
    }

    setSaving(true);
    leaving.current = true;
    const saved = await saveDraft();

    if (!mounted.current) {
      return;
    }

    if (saved) {
      // Saving clears the draft, but the render that turns the guard off may not land before back().
      allowRemoval();
      router.back();
    } else {
      leaving.current = false;
      setFailed(true);
      setSaving(false);
    }
  }

  function addDay() {
    const added = RoutineDayId.parse(uuidv7());

    editDraft({ kind: 'add-day', dayId: added });
    setDayId(added);
  }

  return (
    <RoutineEditor
      mode={mode}
      routine={draft}
      step={step}
      day={day}
      saving={saving}
      failed={failed}
      onStep={onStep}
      onDay={setDayId}
      onEdit={editDraft}
      onAddDay={addDay}
      onAddExercise={onAddExercise}
      onSwapExercise={onSwapExercise}
      onClose={onClose}
      onSave={() => void save()}
    />
  );
}
